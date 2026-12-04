import "dotenv/config";
import express, { type Request, type Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BigQuery } from "@google-cloud/bigquery";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { renderPreviewPageHtml } from "./preview.js";
import type {
  CustomAnalysisPayload,
  CustomSeriesSpec,
  DistributorSharePayload,
  DistributorShareRow,
  MonthlyBoxofficePayload,
  MonthlyBoxofficeRow,
  TopMovieRow,
  TopMoviesPayload,
  WeeklyMovieTrendPayload,
  WeeklyTrendRow,
} from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_RESOURCE_URI = "ui://boxoffice/dashboard";
const TABLE_ID_PATTERN = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+$/;

const READ_ONLY_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const bigquery = new BigQuery();

/**
 * Validates and normalizes BQ_TABLE_ID from environment variables to prevent SQL injection
 * on the interpolated table identifier.
 */
function getTableId(): string {
  const raw = process.env.BQ_TABLE_ID?.trim();
  if (!raw) {
    throw new Error(
      "BQ_TABLE_ID environment variable is not set (expected format: project.dataset.table)."
    );
  }
  const normalized = raw.replace(/^`+|`+$/g, "");
  if (!TABLE_ID_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid BQ_TABLE_ID format: "${normalized}". Expected project.dataset.table.`
    );
  }
  return normalized;
}

function toNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "object" && "value" in value) {
    const inner = (value as { value?: unknown }).value;
    return inner === null || inner === undefined ? null : String(inner);
  }
  return String(value);
}

async function loadDashboardHtml(): Promise<string> {
  const candidates = [
    path.join(__dirname, "ui", "index.html"),
    path.resolve(process.cwd(), "dist", "ui", "index.html"),
  ];

  for (const candidate of candidates) {
    try {
      return await fs.readFile(candidate, "utf-8");
    } catch {
      // Try next candidate path
    }
  }

  throw new Error(
    `Dashboard HTML bundle not found. Checked: ${candidates.join(", ")}. Run "npm run build:ui" first.`
  );
}

function formatNumberKo(num: number): string {
  return Math.round(num).toLocaleString("ko-KR");
}

const MAX_BYTES_BILLED = "1000000000";

const FORBIDDEN_SQL_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|MERGE|GRANT|REVOKE|CALL|EXECUTE|EXPORT|LOAD|INTO|INFORMATION_SCHEMA|EXTERNAL_QUERY|SYSTEM_TIME|TABLE_QUERY)\b/i;

const CLAUSE_KEYWORDS = new Set([
  "where",
  "group",
  "order",
  "limit",
  "offset",
  "having",
  "qualify",
  "window",
  "union",
  "intersect",
  "except",
  "join",
  "inner",
  "left",
  "right",
  "full",
  "cross",
  "on",
  "using",
  "as",
  "tablesample",
  "pivot",
  "unpivot",
  "for",
]);

function findClosingParen(sql: string, openIdx: number): number {
  let depth = 1;
  let i = openIdx + 1;
  while (i < sql.length && depth > 0) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")") depth--;
    i++;
  }
  return depth === 0 ? i : -1;
}

function maskFromInsideFunctions(sql: string): string {
  const fnRegex = /\b(?:EXTRACT|TRIM|SUBSTRING)\s*\(/gi;
  let result = "";
  let cursor = 0;
  let fnMatch: RegExpExecArray | null;

  while ((fnMatch = fnRegex.exec(sql)) !== null) {
    if (fnMatch.index < cursor) continue;
    result += sql.slice(cursor, fnMatch.index);
    const openIdx = fnMatch.index + fnMatch[0].length - 1;
    const endIdx = findClosingParen(sql, openIdx);
    result += "__FN__()";
    cursor = endIdx === -1 ? sql.length : endIdx;
  }

  result += sql.slice(cursor);
  return result;
}

function skipWhitespace(sql: string, pos: number): number {
  while (pos < sql.length && /\s/.test(sql[pos])) {
    pos++;
  }
  return pos;
}

function assertNoCommaJoinAfterRelation(afterRelation: string): void {
  let rest = afterRelation.trimStart();
  if (/^AS\s+(?:`[^`]+`|[a-zA-Z_][a-zA-Z0-9_]*)/i.test(rest)) {
    rest = rest.replace(/^AS\s+(?:`[^`]+`|[a-zA-Z_][a-zA-Z0-9_]*)/i, "").trimStart();
  } else {
    const aliasMatch = rest.match(/^(`[^`]+`|[a-zA-Z_][a-zA-Z0-9_]*)/);
    if (aliasMatch && !CLAUSE_KEYWORDS.has(aliasMatch[1].replace(/`/g, "").toLowerCase())) {
      rest = rest.slice(aliasMatch[1].length).trimStart();
    }
  }
  if (rest.startsWith(",")) {
    throw new Error("보안을 위해 FROM 절의 콤마(,) 조인은 허용되지 않습니다.");
  }
}

/**
 * Extracts all CTE names declared in `WITH c1 AS (...), c2 AS (...)` chains,
 * walking balanced parentheses so chained and nested CTEs are reliably whitelisted.
 */
function extractCteNames(sql: string): Set<string> {
  const cteNames = new Set<string>();
  const withRegex = /\bWITH\b/gi;
  let withMatch: RegExpExecArray | null;

  while ((withMatch = withRegex.exec(sql)) !== null) {
    let pos = skipWhitespace(sql, withMatch.index + withMatch[0].length);
    if (/^RECURSIVE\b/i.test(sql.slice(pos))) {
      pos = skipWhitespace(sql, pos + "RECURSIVE".length);
    }

    while (pos < sql.length) {
      const nameMatch = sql.slice(pos).match(/^(`[^`]+`|[a-zA-Z_][a-zA-Z0-9_]*)/);
      if (!nameMatch) break;

      const rawName = nameMatch[1];
      if (rawName.includes(".")) break;

      pos = skipWhitespace(sql, pos + rawName.length);
      const asParenMatch = sql.slice(pos).match(/^AS\s*\(/i);
      if (!asParenMatch) break;

      const normalizedName = rawName.replace(/`/g, "").toLowerCase();
      cteNames.add(normalizedName);

      const openParenIdx = pos + asParenMatch[0].length - 1;
      const closeParenIdx = findClosingParen(sql, openParenIdx);
      if (closeParenIdx === -1) {
        throw new Error("CTE 괄호 구문이 올바르게 닫히지 않았습니다.");
      }

      pos = skipWhitespace(sql, closeParenIdx);
      if (sql[pos] === ",") {
        pos = skipWhitespace(sql, pos + 1);
        continue;
      }
      break;
    }
  }

  return cteNames;
}

/**
 * Validates that a custom BigQuery SQL query is read-only (SELECT/WITH), single-statement,
 * and references ONLY the {{TABLE}} placeholder (plus CTE aliases declared inside the query)
 * before substituting the validated table ID.
 */
function validateAndPrepareCustomSql(rawSql: string, tableId: string): string {
  const withoutComments = rawSql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .trim()
    .replace(/;+\s*$/, "")
    .trim();

  if (!withoutComments) {
    throw new Error("SQL 쿼리가 비어 있습니다.");
  }

  // Strip string literals when checking for stacked statements, forbidden keywords, and table references.
  const withoutStrings = withoutComments
    .replace(/'([^'\\]|\\.)*'/g, "''")
    .replace(/"([^"\\]|\\.)*"/g, '""');

  if (withoutStrings.includes(";")) {
    throw new Error("다중 SQL 문(세미콜론)은 허용되지 않습니다.");
  }

  if (!/^(SELECT|WITH)\b/i.test(withoutComments)) {
    throw new Error("SELECT 또는 WITH로 시작하는 읽기 전용 쿼리만 허용됩니다.");
  }

  if (FORBIDDEN_SQL_KEYWORDS.test(withoutStrings)) {
    throw new Error("허용되지 않는 SQL 키워드가 포함되어 있습니다.");
  }

  if (!/\{\{TABLE\}\}/.test(withoutComments)) {
    throw new Error("쿼리의 FROM 절에는 반드시 `{{TABLE}}` 플레이스홀더를 사용해야 합니다.");
  }

  // Replace {{TABLE}} with a safe sentinel and mask EXTRACT/TRIM/SUBSTRING bodies that contain FROM.
  const tableCheckSql = maskFromInsideFunctions(
    withoutStrings.replace(/`?\{\{TABLE\}\}`?/g, "__BOXOFFICE_TABLE__")
  );

  // Collect all CTE names (including chained WITH c1 AS (...), c2 AS (...) declarations).
  const allowedRelations = extractCteNames(tableCheckSql);
  allowedRelations.add("__boxoffice_table__");

  // Inspect every FROM / JOIN target to block any external or other table references.
  const fromJoinRegex = /\b(?:FROM|JOIN)\s+/gi;
  let match: RegExpExecArray | null;
  while ((match = fromJoinRegex.exec(tableCheckSql)) !== null) {
    const restOffset = match.index + match[0].length;
    const rest = tableCheckSql.slice(restOffset);
    if (rest.startsWith("(")) {
      const closeIdx = findClosingParen(tableCheckSql, restOffset);
      if (closeIdx === -1) {
        throw new Error("서브쿼리 괄호 구문이 올바르게 닫히지 않았습니다.");
      }
      assertNoCommaJoinAfterRelation(tableCheckSql.slice(closeIdx));
      continue;
    }
    if (/^UNNEST\s*\(/i.test(rest)) {
      continue;
    }

    const tokenMatch = rest.match(
      /^(`[^`]+`(?:\.`[^`]+`)*|[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)/
    );
    if (!tokenMatch) {
      throw new Error("FROM/JOIN 절의 테이블 형식을 확인할 수 없습니다.");
    }

    const rawTarget = tokenMatch[1];
    if (rawTarget.includes(".")) {
      throw new Error("허용된 테이블({{TABLE}}) 외의 다른 테이블 참조는 금지됩니다.");
    }

    const normalizedTarget = rawTarget.replace(/`/g, "").toLowerCase();
    if (!allowedRelations.has(normalizedTarget)) {
      throw new Error(
        `허용되지 않은 테이블 참조('${rawTarget}')가 감지되었습니다. \`{{TABLE}}\` 또는 CTE만 사용할 수 있습니다.`
      );
    }

    assertNoCommaJoinAfterRelation(rest.slice(rawTarget.length));
  }

  return withoutComments.replace(/`?\{\{TABLE\}\}`?/g, `\`${tableId}\``);
}

function normalizeCustomCell(value: unknown, forceNumeric: boolean): string | number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (forceNumeric) {
    return toNumber(value);
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return toNumber(value);
  }
  if (typeof value === "object" && "value" in value) {
    const inner = (value as { value?: unknown }).value;
    return inner === null || inner === undefined ? null : String(inner);
  }
  return String(value);
}

function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "korea-boxoffice-explorer",
    version: "1.0.0",
  });

  // 1. UI 리소스 등록 (단일 HTML 번들)
  registerAppResource(
    server,
    "박스오피스 대시보드 UI",
    UI_RESOURCE_URI,
    {
      description: "2024~2025 한국 일일 박스오피스 시각화 대시보드",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => {
      const html = await loadDashboardHtml();
      return {
        contents: [
          {
            uri: UI_RESOURCE_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
          },
        ],
      };
    }
  );

  // 2. 월별 박스오피스 추이 도구
  registerAppTool(
    server,
    "get_monthly_boxoffice",
    {
      title: "월별 박스오피스 추이 조회",
      description:
        "2024년과 2025년의 연·월별 총관객수, 총매출액, 상영 영화 수(중복 제외), 한국영화 vs 외국영화 수치를 집계합니다.",
      inputSchema: {
        year: z
          .enum(["2024", "2025", "ALL"])
          .default("ALL")
          .describe("조회 연도 (2024, 2025, 또는 전체 2024~2025 ALL)"),
        metric: z
          .enum(["audience", "sales", "movie_count"])
          .default("audience")
          .describe("기본 표시 지표 (audience: 관객수, sales: 매출액, movie_count: 상영 영화 수)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: {
        ui: { resourceUri: UI_RESOURCE_URI },
        "com.google.antigravity/ui": {
          entrypoints: [
            { type: "aux_pane", title: "박스오피스 대시보드" },
            { type: "global", title: "박스오피스" },
          ],
        },
      },
    },
    async ({ year, metric }) => {
      const tableId = getTableId();
      const years = year === "ALL" ? [2024, 2025] : [Number(year)];

      const query = `
        SELECT
          EXTRACT(YEAR FROM \`날짜\`) AS year,
          EXTRACT(MONTH FROM \`날짜\`) AS month,
          SUM(\`관객수\`) AS total_audience,
          SUM(\`매출액\`) AS total_sales,
          COUNT(DISTINCT \`영화명\`) AS movie_count,
          SUM(CASE WHEN \`대표국적\` = '한국' THEN \`관객수\` ELSE 0 END) AS korean_audience,
          SUM(CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`관객수\` ELSE 0 END) AS foreign_audience,
          SUM(CASE WHEN \`대표국적\` = '한국' THEN \`매출액\` ELSE 0 END) AS korean_sales,
          SUM(CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`매출액\` ELSE 0 END) AS foreign_sales,
          COUNT(DISTINCT CASE WHEN \`대표국적\` = '한국' THEN \`영화명\` END) AS korean_movie_count,
          COUNT(DISTINCT CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`영화명\` END) AS foreign_movie_count
        FROM \`${tableId}\`
        WHERE EXTRACT(YEAR FROM \`날짜\`) IN UNNEST(@years)
        GROUP BY year, month
        ORDER BY year ASC, month ASC
      `;

      const [rawRows] = await bigquery.query({
        query,
        params: { years },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const rows: MonthlyBoxofficeRow[] = (rawRows as Record<string, unknown>[]).map((r) => ({
        year: toNumber(r.year),
        month: toNumber(r.month),
        total_audience: toNumber(r.total_audience),
        total_sales: toNumber(r.total_sales),
        movie_count: toNumber(r.movie_count),
        korean_audience: toNumber(r.korean_audience),
        foreign_audience: toNumber(r.foreign_audience),
        korean_sales: toNumber(r.korean_sales),
        foreign_sales: toNumber(r.foreign_sales),
        korean_movie_count: toNumber(r.korean_movie_count),
        foreign_movie_count: toNumber(r.foreign_movie_count),
      }));

      const totalAudience = rows.reduce((sum, r) => sum + r.total_audience, 0);
      const totalSales = rows.reduce((sum, r) => sum + r.total_sales, 0);
      const payload: MonthlyBoxofficePayload = {
        view: "monthly",
        year,
        metric,
        rows,
      };

      return {
        content: [
          {
            type: "text",
            text: `${year === "ALL" ? "2024~2025년" : `${year}년`} 월별 박스오피스 집계 데이터(${rows.length}개월, 총 관객수 ${formatNumberKo(totalAudience)}명, 총 매출액 ${formatNumberKo(totalSales)}원)를 불러왔습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 3. 연간 흥행 영화 Top 20 도구
  registerAppTool(
    server,
    "get_top_movies",
    {
      title: "흥행 영화 Top 20 조회",
      description:
        "특정 연도(2024 또는 2025)의 관객수 또는 매출액 기준 상위 20개 영화를 조회합니다.",
      inputSchema: {
        year: z.enum(["2024", "2025"]).default("2024").describe("조회 연도 (2024 또는 2025)"),
        metric: z
          .enum(["audience", "sales"])
          .default("audience")
          .describe("정렬 기준 (audience: 관객수, sales: 매출액)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ year, metric }) => {
      const tableId = getTableId();
      const orderColumn = metric === "audience" ? "year_audience" : "year_sales";

      const query = `
        SELECT
          \`영화명\` AS movie_name,
          FORMAT_DATE('%Y-%m-%d', MIN(\`개봉일\`)) AS release_date,
          ANY_VALUE(\`배급사\`) AS distributor,
          ANY_VALUE(\`대표국적\`) AS country,
          ANY_VALUE(\`장르\`) AS genre,
          SUM(\`관객수\`) AS year_audience,
          SUM(\`매출액\`) AS year_sales,
          MAX(\`누적관객수\`) AS cumulative_audience
        FROM \`${tableId}\`
        WHERE EXTRACT(YEAR FROM \`날짜\`) = @year
        GROUP BY \`영화명\`
        ORDER BY ${orderColumn} DESC
        LIMIT 20
      `;

      const [rawRows] = await bigquery.query({
        query,
        params: { year: Number(year) },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const rows: TopMovieRow[] = (rawRows as Record<string, unknown>[]).map((r) => ({
        movie_name: toStringOrNull(r.movie_name) ?? "제목 미상",
        release_date: toStringOrNull(r.release_date),
        distributor: toStringOrNull(r.distributor),
        country: toStringOrNull(r.country),
        genre: toStringOrNull(r.genre),
        year_audience: toNumber(r.year_audience),
        year_sales: toNumber(r.year_sales),
        cumulative_audience: toNumber(r.cumulative_audience),
      }));

      const topMovie = rows[0];
      const summaryText = topMovie
        ? `${year}년 ${metric === "audience" ? "관객수" : "매출액"} 기준 흥행 Top ${rows.length} 영화입니다. 1위는 '${topMovie.movie_name}'(${metric === "audience" ? `${formatNumberKo(topMovie.year_audience)}명` : `${formatNumberKo(topMovie.year_sales)}원`})입니다.`
        : `${year}년 조건에 해당하는 영화 데이터가 없습니다.`;

      const payload: TopMoviesPayload = {
        view: "top20",
        year,
        metric,
        rows,
      };

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: payload,
      };
    }
  );

  // 4. 영화별 주간 관객수 추이 비교 도구
  registerAppTool(
    server,
    "get_weekly_movie_trend",
    {
      title: "영화별 주간 관객수 추이 비교",
      description:
        "최대 5개 영화의 주간 관객수 추이를 개봉 N주차(release_week, 0~12주차) 또는 달력 주차(calendar) 기준으로 비교합니다.",
      inputSchema: {
        movies: z
          .array(z.string().trim().min(1))
          .min(1)
          .max(5)
          .describe("비교할 영화명 배열 (1~5개)"),
        alignMode: z
          .enum(["calendar", "release_week"])
          .default("release_week")
          .describe("정렬 기준 (release_week: 개봉 0~12주차, calendar: 달력 월요일 시작 주간)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ movies, alignMode }) => {
      const tableId = getTableId();
      const uniqueMovies = Array.from(new Set(movies.map((m) => m.trim()).filter(Boolean))).slice(
        0,
        5
      );

      const query =
        alignMode === "release_week"
          ? `
            SELECT
              \`영화명\` AS movie_name,
              CAST(DATE_DIFF(\`날짜\`, \`개봉일\`, WEEK) AS STRING) AS week_key,
              SUM(\`관객수\`) AS weekly_audience,
              SUM(\`매출액\`) AS weekly_sales,
              MAX(\`누적관객수\`) AS cumulative_audience
            FROM \`${tableId}\`
            WHERE \`영화명\` IN UNNEST(@movies)
              AND \`개봉일\` IS NOT NULL
              AND DATE_DIFF(\`날짜\`, \`개봉일\`, WEEK) BETWEEN 0 AND 12
            GROUP BY movie_name, week_key
            ORDER BY CAST(week_key AS INT64) ASC, movie_name ASC
          `
          : `
            SELECT
              \`영화명\` AS movie_name,
              FORMAT_DATE('%Y-%m-%d', DATE_TRUNC(\`날짜\`, WEEK(MONDAY))) AS week_key,
              SUM(\`관객수\`) AS weekly_audience,
              SUM(\`매출액\`) AS weekly_sales,
              MAX(\`누적관객수\`) AS cumulative_audience
            FROM \`${tableId}\`
            WHERE \`영화명\` IN UNNEST(@movies)
            GROUP BY movie_name, week_key
            ORDER BY week_key ASC, movie_name ASC
          `;

      const [rawRows] = await bigquery.query({
        query,
        params: { movies: uniqueMovies },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const rows: WeeklyTrendRow[] = (rawRows as Record<string, unknown>[]).map((r) => ({
        movie_name: toStringOrNull(r.movie_name) ?? "",
        week_key: toStringOrNull(r.week_key) ?? "",
        weekly_audience: toNumber(r.weekly_audience),
        weekly_sales: toNumber(r.weekly_sales),
        cumulative_audience: toNumber(r.cumulative_audience),
      }));

      const payload: WeeklyMovieTrendPayload = {
        view: "weekly",
        movies: uniqueMovies,
        alignMode,
        rows,
      };

      return {
        content: [
          {
            type: "text",
            text: `${uniqueMovies.join(", ")}의 주간 관객수 추이(${alignMode === "release_week" ? "개봉 0~12주차 정렬" : "달력 주차 정렬"}, 데이터 ${rows.length}건)를 조회했습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 5. 배급사 / 장르별 점유율 도구
  registerAppTool(
    server,
    "get_distributor_share",
    {
      title: "배급사·장르별 점유율 조회",
      description:
        "특정 연도(2024 또는 2025)의 배급사 또는 장르별 관객수, 매출액, 상영횟수 점유율(상위 10개 + 기타)을 집계합니다.",
      inputSchema: {
        year: z.enum(["2024", "2025"]).default("2024").describe("조회 연도 (2024 또는 2025)"),
        groupBy: z
          .enum(["distributor", "genre"])
          .default("distributor")
          .describe("집계 기준 (distributor: 배급사, genre: 장르)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ year, groupBy }) => {
      const tableId = getTableId();
      const groupColumn = groupBy === "distributor" ? "배급사" : "장르";

      const query = `
        WITH base AS (
          SELECT
            COALESCE(NULLIF(TRIM(\`${groupColumn}\`), ''), '미상') AS group_name,
            SUM(\`관객수\`) AS total_audience,
            SUM(\`매출액\`) AS total_sales,
            SUM(\`상영횟수\`) AS total_screenings
          FROM \`${tableId}\`
          WHERE EXTRACT(YEAR FROM \`날짜\`) = @year
          GROUP BY group_name
        ),
        ranked AS (
          SELECT
            group_name,
            total_audience,
            total_sales,
            total_screenings,
            ROW_NUMBER() OVER (ORDER BY total_audience DESC) AS rn
          FROM base
        ),
        bucketed AS (
          SELECT
            CASE WHEN rn <= 10 THEN group_name ELSE '기타' END AS name,
            CASE WHEN rn <= 10 THEN rn ELSE 11 END AS sort_order,
            total_audience,
            total_sales,
            total_screenings
          FROM ranked
        )
        SELECT
          name,
          MIN(sort_order) AS sort_order,
          SUM(total_audience) AS total_audience,
          SUM(total_sales) AS total_sales,
          SUM(total_screenings) AS total_screenings
        FROM bucketed
        GROUP BY name
        ORDER BY sort_order ASC, total_audience DESC
      `;

      const [rawRows] = await bigquery.query({
        query,
        params: { year: Number(year) },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const baseRows = (rawRows as Record<string, unknown>[]).map((r) => ({
        name: toStringOrNull(r.name) ?? "미상",
        total_audience: toNumber(r.total_audience),
        total_sales: toNumber(r.total_sales),
        total_screenings: toNumber(r.total_screenings),
      }));

      const totalAudience = baseRows.reduce((sum, r) => sum + r.total_audience, 0);
      const totalSales = baseRows.reduce((sum, r) => sum + r.total_sales, 0);
      const totalScreenings = baseRows.reduce((sum, r) => sum + r.total_screenings, 0);

      const rows: DistributorShareRow[] = baseRows.map((r) => ({
        ...r,
        audience_share:
          totalAudience > 0 ? Number(((r.total_audience / totalAudience) * 100).toFixed(2)) : 0,
        sales_share: totalSales > 0 ? Number(((r.total_sales / totalSales) * 100).toFixed(2)) : 0,
      }));

      const label = groupBy === "distributor" ? "배급사" : "장르";
      const leader = rows[0];
      const summaryText = leader
        ? `${year}년 ${label}별 점유율(상위 10개 + 기타)입니다. 1위는 '${leader.name}'(${leader.audience_share}%, ${formatNumberKo(leader.total_audience)}명)입니다.`
        : `${year}년 ${label}별 집계 데이터가 없습니다.`;

      const payload: DistributorSharePayload = {
        view: "share",
        year,
        groupBy,
        totalAudience,
        totalSales,
        totalScreenings,
        rows,
      };

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: payload,
      };
    }
  );

  // 6. 자유 분석용 동적 BigQuery SQL + 차트 도구
  registerAppTool(
    server,
    "analyze_custom_boxoffice",
    {
      title: "맞춤 박스오피스 자유 분석 및 시각화",
      description: [
        "정형 메뉴에 없는 다양한 질문(상영 영화 수 추이, 관람등급별 비교, 요일별 패턴, 감독/배우별 흥행, 스크린수 효율 등)을 읽기 전용 BigQuery SQL로 집계하고 즉시 차트로 렌더링합니다.",
        "규칙: (1) SELECT 또는 WITH로 시작하는 단일 쿼리만 작성하세요. (2) FROM 절에는 반드시 `{{TABLE}}` 플레이스홀더를 사용하세요. (3) 한글 컬럼명은 반드시 백틱(`)으로 감싸세요. (4) 집계 결과를 최대 200행 이하로 LIMIT하세요. (5) GROUP BY 집계 후 윈도우 함수(ROW_NUMBER, RANK, SUM OVER 등)로 순위·비율을 구할 때는 반드시 다중 CTE(`WITH step1 AS (... GROUP BY ...), step2 AS (... ROW_NUMBER() OVER (...) FROM step1) SELECT ... FROM step2`)로 단계를 분리하고, GROUP BY하지 않은 원본 컬럼(`날짜` 등)을 윈도우 함수에서 직접 참조하지 마세요.",
        "사용 가능 컬럼(24개): `날짜`(DATE), `순위`(INT), `영화명`(STRING), `개봉일`(DATE), `매출액`(INT), `매출액점유율`(FLOAT), `매출액증감_전일대비`(INT), `매출액증감율_전일대비`(FLOAT), `누적매출액`(FLOAT), `관객수`(INT), `관객수증감_전일대비`(INT), `관객수증감율_전일대비`(FLOAT), `누적관객수`(INT), `스크린수`(INT), `상영횟수`(INT), `대표국적`(STRING), `국적`(STRING), `제작사`(STRING), `배급사`(STRING), `등급`(STRING), `장르`(STRING), `감독`(STRING), `배우`(STRING).",
      ].join(" "),
      inputSchema: {
        title: z.string().min(1).describe("차트 제목"),
        description: z.string().optional().describe("차트 부제목 또는 분석 설명"),
        sql: z
          .string()
          .min(1)
          .describe("BigQuery Standard SQL (FROM `{{TABLE}}` 사용, SELECT/WITH 읽기 전용)"),
        chartType: z
          .enum(["bar", "horizontalBar", "line", "combo", "doughnut", "table"])
          .default("bar")
          .describe("시각화 차트 유형"),
        xKey: z.string().min(1).describe("X축(라벨)으로 사용할 SELECT 결과 컬럼 별칭"),
        series: z
          .array(
            z.object({
              key: z.string().min(1).describe("Y축 수치 컬럼 별칭"),
              label: z.string().min(1).describe("범례 표시명 (예: 총 매출액, 상영 영화 수)"),
              type: z
                .enum(["bar", "line"])
                .optional()
                .describe("combo 차트일 때 시리즈별 형태"),
              yAxisId: z
                .enum(["y", "y1"])
                .optional()
                .describe("이중축 사용 시 'y'(좌측) 또는 'y1'(우측)"),
            })
          )
          .min(1)
          .max(6)
          .describe("시각화할 수치 시리즈 목록 (1~6개)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ title, description, sql, chartType, xKey, series }) => {
      const tableId = getTableId();
      const preparedSql = validateAndPrepareCustomSql(sql, tableId);

      const [rawRows] = await bigquery.query({
        query: preparedSql,
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const numericKeys = new Set(series.map((s) => s.key));
      const sliced = (rawRows as Record<string, unknown>[]).slice(0, 200);
      const rows = sliced.map((raw) => {
        const normalized: Record<string, string | number | null> = {};
        for (const [k, v] of Object.entries(raw)) {
          normalized[k] = normalizeCustomCell(v, numericKeys.has(k));
        }
        return normalized;
      });

      const typedSeries: CustomSeriesSpec[] = series.map((s) => ({
        key: s.key,
        label: s.label,
        type: s.type,
        yAxisId: s.yAxisId,
      }));

      const payload: CustomAnalysisPayload = {
        view: "custom",
        title,
        description,
        sql: preparedSql,
        chartType,
        xKey,
        series: typedSeries,
        rows,
      };

      return {
        content: [
          {
            type: "text",
            text: `'${title}' 맞춤 분석 결과 ${rows.length}건을 조회하여 ${chartType} 차트로 표시했습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  return server;
}

async function startServer(): Promise<void> {
  if (process.argv.includes("--stdio")) {
    const server = createMcpServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    return;
  }

  const app = express();
  app.use(express.json({ limit: "2mb" }));

  const enablePreview =
    process.env.NODE_ENV !== "production" || process.env.ENABLE_PREVIEW === "true";

  if (enablePreview) {
    app.get("/", (_req: Request, res: Response) => {
      res.redirect("/preview");
    });

    app.get("/preview", (_req: Request, res: Response) => {
      res.type("html").send(renderPreviewPageHtml());
    });
  } else {
    app.get("/", (_req: Request, res: Response) => {
      res.json({
        service: "korea-boxoffice-mcp-app",
        mcpEndpoint: "/mcp",
        healthEndpoint: "/health",
      });
    });
  }

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "korea-boxoffice-mcp-app",
      tableConfigured: Boolean(process.env.BQ_TABLE_ID),
    });
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Error handling /mcp request:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal server error",
          },
          id: null,
        });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed.",
      },
      id: null,
    });
  };

  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);

  const port = Number(process.env.PORT) || 8080;
  app.listen(port, () => {
    console.log(`Boxoffice MCP Server listening on port ${port}`);
    if (enablePreview) {
      console.log(`Local UI Preview: http://localhost:${port}/preview`);
    }
  });
}

startServer().catch((err) => {
  console.error("Failed to start Boxoffice MCP Server:", err);
  process.exit(1);
});
