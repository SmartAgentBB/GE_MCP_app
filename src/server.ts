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
import {
  exportToGoogleSheet,
  extractUserOAuthAccessToken,
  getExportConfig,
  sheetExportInputZodShape,
} from "./sheets.js";
import {
  type CustomAnalysisPayload,
  type CustomSeriesSpec,
  type DataRangePayload,
  type DistributorSharePayload,
  type DistributorShareRow,
  type DistributorTrendRow,
  type MonthlyBoxofficePayload,
  type MonthlyBoxofficeRow,
  type MonthlyCompareRow,
  type MovieRunSummary,
  type MovieSearchCandidate,
  type MovieSearchPayload,
  type ShareGroupByOption,
  type TopMovieRow,
  type TopMoviesPayload,
  type WeeklyMovieTrendPayload,
  type WeeklyTrendRow,
  type YearlyOverviewPayload,
  type YearlyOverviewRow,
} from "./types.js";
import {
  clampYear,
  extractRequestedYearsFromScope,
  getCachedYearRange,
  resolveScopeDateRange,
  resolveTableYearRange,
} from "./yearRange.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_RESOURCE_URI = "ui://boxoffice/dashboard";
const TABLE_ID_PATTERN = /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+$/;
const MAX_BYTES_BILLED = "3000000000";
const YEAR_INPUT_MIN = 1900;
const YEAR_INPUT_MAX = 2100;

const READ_ONLY_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const bqClientCache = new Map<string, BigQuery>();

function getBigQueryClient(tableId: string): BigQuery {
  const projectId =
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim() ||
    tableId.split(".")[0];
  const cacheKey = projectId || "__default__";
  let client = bqClientCache.get(cacheKey);
  if (!client) {
    client = projectId ? new BigQuery({ projectId }) : new BigQuery();
    bqClientCache.set(cacheKey, client);
  }
  return client;
}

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

function getGroupColumnSql(groupBy: ShareGroupByOption): string {
  switch (groupBy) {
    case "distributor":
      return "TRIM(SPLIT(COALESCE(NULLIF(TRIM(`배급사`), ''), '미상'), ',')[OFFSET(0)])";
    case "genre":
      return "TRIM(SPLIT(COALESCE(NULLIF(TRIM(`장르`), ''), '미상'), ',')[OFFSET(0)])";
    case "country":
      return "COALESCE(NULLIF(TRIM(`대표국적`), ''), '미상')";
    case "rating":
      return "COALESCE(NULLIF(TRIM(`등급`), ''), '미상')";
  }
}

let cachedDashboardHtml: string | null = null;

async function loadDashboardHtml(): Promise<string> {
  if (process.env.NODE_ENV === "production" && cachedDashboardHtml !== null) {
    return cachedDashboardHtml;
  }

  const candidates = [
    path.join(__dirname, "ui", "index.html"),
    path.resolve(process.cwd(), "dist", "ui", "index.html"),
  ];

  for (const candidate of candidates) {
    try {
      const html = await fs.readFile(candidate, "utf-8");
      if (process.env.NODE_ENV === "production") {
        cachedDashboardHtml = html;
      }
      return html;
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

function stripSqlCommentsAndMaskStrings(rawSql: string): {
  sqlForExecution: string;
  maskedSql: string;
} {
  let execBuf = "";
  let maskBuf = "";
  let i = 0;

  const isRawPrefix = (quotePos: number) =>
    quotePos > 0 &&
    (rawSql[quotePos - 1] === "r" || rawSql[quotePos - 1] === "R") &&
    (quotePos === 1 || !/[a-zA-Z0-9_]/.test(rawSql[quotePos - 2]));

  while (i < rawSql.length) {
    const ch = rawSql[i];

    // Block comment /* ... */
    if (ch === "/" && rawSql[i + 1] === "*") {
      const closeIdx = rawSql.indexOf("*/", i + 2);
      if (closeIdx === -1) {
        throw new Error("닫히지 않은 SQL 블록 주석(/*)이 있습니다.");
      }
      execBuf += " ";
      maskBuf += " ";
      i = closeIdx + 2;
      continue;
    }

    // Line comments: -- ... or # ... (outside strings/identifiers)
    if ((ch === "-" && rawSql[i + 1] === "-") || ch === "#") {
      while (i < rawSql.length && rawSql[i] !== "\n" && rawSql[i] !== "\r") {
        i++;
      }
      execBuf += " ";
      maskBuf += " ";
      continue;
    }

    // Backtick-quoted identifier `...`
    if (ch === "`") {
      let end = i + 1;
      while (end < rawSql.length) {
        if (rawSql[end] === "\\") {
          end += 2;
          continue;
        }
        if (rawSql[end] === "`") {
          end++;
          break;
        }
        end++;
      }
      const ident = rawSql.slice(i, end);
      execBuf += ident;
      maskBuf += ident;
      i = end;
      continue;
    }

    // Triple-quoted or single/double-quoted string literal
    if (ch === "'" || ch === '"') {
      const isTriple = rawSql[i + 1] === ch && rawSql[i + 2] === ch;
      const delim = isTriple ? ch.repeat(3) : ch;
      const rawMode = isRawPrefix(i);
      let end = i + delim.length;
      let closed = false;

      while (end < rawSql.length) {
        if (!rawMode && rawSql[end] === "\\") {
          end += 2;
          continue;
        }
        if (rawSql.startsWith(delim, end)) {
          end += delim.length;
          closed = true;
          break;
        }
        end++;
      }

      if (!closed) {
        throw new Error("SQL 문자열 리터럴이 올바르게 닫히지 않았습니다.");
      }

      execBuf += rawSql.slice(i, end);
      maskBuf += "''";
      i = end;
      continue;
    }

    execBuf += ch;
    maskBuf += ch;
    i++;
  }

  return {
    sqlForExecution: execBuf.trim().replace(/;+\s*$/, "").trim(),
    maskedSql: maskBuf.trim().replace(/;+\s*$/, "").trim(),
  };
}

/**
 * Validates that a custom BigQuery SQL query is read-only (SELECT/WITH), single-statement,
 * and references ONLY the {{TABLE}} placeholder (plus CTE aliases declared inside the query)
 * before substituting the validated table ID.
 */
export function validateAndPrepareCustomSql(rawSql: string, tableId: string): string {
  const { sqlForExecution, maskedSql } = stripSqlCommentsAndMaskStrings(rawSql);

  if (!sqlForExecution || !maskedSql) {
    throw new Error("SQL 쿼리가 비어 있습니다.");
  }

  if (maskedSql.includes(";")) {
    throw new Error("다중 SQL 문(세미콜론)은 허용되지 않습니다.");
  }

  if (!/^(SELECT|WITH)\b/i.test(maskedSql)) {
    throw new Error("SELECT 또는 WITH로 시작하는 읽기 전용 쿼리만 허용됩니다.");
  }

  if (FORBIDDEN_SQL_KEYWORDS.test(maskedSql)) {
    throw new Error("허용되지 않는 SQL 키워드가 포함되어 있습니다.");
  }

  if (!/\{\{TABLE\}\}/.test(maskedSql)) {
    throw new Error("쿼리의 FROM 절에는 반드시 `{{TABLE}}` 플레이스홀더를 사용해야 합니다.");
  }

  const tableCheckSql = maskFromInsideFunctions(
    maskedSql.replace(/`?\{\{TABLE\}\}`?/g, "__BOXOFFICE_TABLE__")
  );

  const allowedRelations = extractCteNames(tableCheckSql);
  allowedRelations.add("__boxoffice_table__");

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

  return sqlForExecution.replace(/`?\{\{TABLE\}\}`?/g, `\`${tableId}\``);
}

function logToolAudit(entry: {
  tool: string;
  authMode: "service_account" | "user_oauth" | "server_default";
  status: "success" | "error";
  durationMs: number;
  rowCount?: number;
  mode?: string;
  errorType?: string;
}): void {
  const line = JSON.stringify({
    type: "mcp_tool_audit",
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (process.argv.includes("--stdio")) {
    console.error(line);
  } else {
    console.info(line);
  }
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

function mapYearlyRow(r: Record<string, unknown>): YearlyOverviewRow {
  const totalAudience = toNumber(r.total_audience);
  const top10Audience = toNumber(r.top10_audience);
  return {
    year: toNumber(r.year),
    total_audience: totalAudience,
    total_sales: toNumber(r.total_sales),
    total_screenings: toNumber(r.total_screenings),
    movie_count: toNumber(r.movie_count),
    avg_ticket_price: toNumber(r.avg_ticket_price),
    korean_audience: toNumber(r.korean_audience),
    korean_sales: toNumber(r.korean_sales),
    us_audience: toNumber(r.us_audience),
    jp_audience: toNumber(r.jp_audience),
    other_audience: toNumber(r.other_audience),
    tier_10m_count: toNumber(r.tier_10m_count),
    tier_10m_aud: toNumber(r.tier_10m_aud),
    tier_5m_count: toNumber(r.tier_5m_count),
    tier_5m_aud: toNumber(r.tier_5m_aud),
    tier_mid_count: toNumber(r.tier_mid_count),
    tier_mid_aud: toNumber(r.tier_mid_aud),
    tier_small_count: toNumber(r.tier_small_count),
    tier_small_aud: toNumber(r.tier_small_aud),
    top10_audience: top10Audience,
    top10_share:
      totalAudience > 0 ? Number(((top10Audience / totalAudience) * 100).toFixed(1)) : 0,
  };
}

function mapMonthlyRow(r: Record<string, unknown>): MonthlyBoxofficeRow {
  const totalAudience = toNumber(r.total_audience);
  const totalSales = toNumber(r.total_sales);
  return {
    year: toNumber(r.year),
    month: toNumber(r.month),
    total_audience: totalAudience,
    total_sales: totalSales,
    movie_count: toNumber(r.movie_count),
    avg_ticket_price:
      totalAudience > 0 ? Math.round(totalSales / totalAudience) : toNumber(r.avg_ticket_price),
    korean_audience: toNumber(r.korean_audience),
    foreign_audience: toNumber(r.foreign_audience),
    korean_sales: toNumber(r.korean_sales),
    foreign_sales: toNumber(r.foreign_sales),
    korean_movie_count: toNumber(r.korean_movie_count),
    foreign_movie_count: toNumber(r.foreign_movie_count),
  };
}

function createMcpServer(context?: { userAccessToken?: string }): McpServer {
  const server = new McpServer({
    name: "korea-boxoffice-explorer",
    version: "2.0.0",
  });

  // 1. UI 리소스 등록 (단일 HTML 번들)
  registerAppResource(
    server,
    "박스오피스 인사이트 대시보드 UI",
    UI_RESOURCE_URI,
    {
      description: "한국 일일 박스오피스 장기 트렌드·저널리즘 인사이트 대시보드 (BigQuery 테이블 연도 범위 자동 감지)",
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

  // 2. [신규 기본 홈] 연간 산업 결산 & 구조 변화 도구
  registerAppTool(
    server,
    "get_yearly_overview",
    {
      title: "연간 영화산업 결산 및 구조 변화 조회",
      description:
        "BigQuery 테이블에 적재된 전체 연도 범위를 자동 감지하여 연도별 총관객수, 매출액, 평균 티켓가(객단가), 국적별 점유율, 흥행 체급별(1000만+/500~1000만/100~500만 중박/100만 미만) 양극화, Top 10 집중도 및 기준연도(기본 2019 정점) 대비 회복률을 집계합니다.",
      inputSchema: {
        startYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("조회 시작 연도 (미지정 시 테이블 내 최초 연도 자동 적용)"),
        endYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("조회 종료 연도 (미지정 시 테이블 내 최신 연도 자동 적용)"),
        benchmarkYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("회복률 비교 기준 연도 (기본 2019년 팬데믹 직전 정점)"),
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
    async ({ startYear, endYear, benchmarkYear }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);
      const requestedYears = [startYear, endYear, benchmarkYear].filter(
        (v): v is number => v !== undefined
      );
      const dataRange = await resolveTableYearRange(bigquery, tableId, {
        requestedYears,
        maxBytesBilled: MAX_BYTES_BILLED,
      });
      const resolvedStart = clampYear(startYear ?? dataRange.minYear, dataRange.minYear, dataRange);
      const resolvedEnd = clampYear(endYear ?? dataRange.maxYear, dataRange.maxYear, dataRange);
      const sYr = Math.min(resolvedStart, resolvedEnd);
      const eYr = Math.max(resolvedStart, resolvedEnd);
      const bmYr = clampYear(benchmarkYear ?? 2019, dataRange.minYear, dataRange);
      const scanStartYear = Math.min(sYr, bmYr);
      const scanEndYear = Math.max(eYr, bmYr);

      const query = `
        WITH base AS (
          SELECT
            EXTRACT(YEAR FROM \`날짜\`) AS year,
            \`영화명\` AS movie_name,
            \`개봉일\` AS release_date,
            \`관객수\` AS audience,
            \`매출액\` AS sales,
            \`상영횟수\` AS screenings,
            IFNULL(TRIM(\`대표국적\`), '') AS country
          FROM \`${tableId}\`
          WHERE \`날짜\` BETWEEN DATE(@scanStartYear, 1, 1) AND DATE(@scanEndYear, 12, 31)
        ),
        annual_totals AS (
          SELECT
            year,
            SUM(audience) AS total_audience,
            SUM(sales) AS total_sales,
            SUM(screenings) AS total_screenings,
            COUNT(DISTINCT movie_name) AS movie_count,
            ROUND(SAFE_DIVIDE(SUM(sales), SUM(audience))) AS avg_ticket_price,
            SUM(CASE WHEN country = '한국' THEN audience ELSE 0 END) AS korean_audience,
            SUM(CASE WHEN country = '한국' THEN sales ELSE 0 END) AS korean_sales,
            SUM(CASE WHEN country = '미국' THEN audience ELSE 0 END) AS us_audience,
            SUM(CASE WHEN country = '일본' THEN audience ELSE 0 END) AS jp_audience,
            SUM(CASE WHEN country NOT IN ('한국', '미국', '일본') THEN audience ELSE 0 END) AS other_audience
          FROM base
          GROUP BY year
        ),
        movie_year AS (
          SELECT
            year,
            movie_name,
            release_date,
            SUM(audience) AS aud
          FROM base
          GROUP BY year, movie_name, release_date
        ),
        movie_ranked AS (
          SELECT
            year,
            aud,
            ROW_NUMBER() OVER (PARTITION BY year ORDER BY aud DESC) AS rn
          FROM movie_year
        ),
        tier_stats AS (
          SELECT
            year,
            COUNTIF(aud >= 10000000) AS tier_10m_count,
            SUM(CASE WHEN aud >= 10000000 THEN aud ELSE 0 END) AS tier_10m_aud,
            COUNTIF(aud >= 5000000 AND aud < 10000000) AS tier_5m_count,
            SUM(CASE WHEN aud >= 5000000 AND aud < 10000000 THEN aud ELSE 0 END) AS tier_5m_aud,
            COUNTIF(aud >= 1000000 AND aud < 5000000) AS tier_mid_count,
            SUM(CASE WHEN aud >= 1000000 AND aud < 5000000 THEN aud ELSE 0 END) AS tier_mid_aud,
            COUNTIF(aud < 1000000) AS tier_small_count,
            SUM(CASE WHEN aud < 1000000 THEN aud ELSE 0 END) AS tier_small_aud,
            SUM(CASE WHEN rn <= 10 THEN aud ELSE 0 END) AS top10_audience
          FROM movie_ranked
          GROUP BY year
        )
        SELECT
          a.*,
          IFNULL(t.tier_10m_count, 0) AS tier_10m_count,
          IFNULL(t.tier_10m_aud, 0) AS tier_10m_aud,
          IFNULL(t.tier_5m_count, 0) AS tier_5m_count,
          IFNULL(t.tier_5m_aud, 0) AS tier_5m_aud,
          IFNULL(t.tier_mid_count, 0) AS tier_mid_count,
          IFNULL(t.tier_mid_aud, 0) AS tier_mid_aud,
          IFNULL(t.tier_small_count, 0) AS tier_small_count,
          IFNULL(t.tier_small_aud, 0) AS tier_small_aud,
          IFNULL(t.top10_audience, 0) AS top10_audience
        FROM annual_totals a
        LEFT JOIN tier_stats t ON a.year = t.year
        ORDER BY a.year ASC
      `;

      const [rawRows] = await bigquery.query({
        query,
        params: { scanStartYear, scanEndYear },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const allRows = (rawRows as Record<string, unknown>[]).map(mapYearlyRow);
      const rows = allRows.filter((r) => r.year >= sYr && r.year <= eYr);
      const benchmarkRow = allRows.find((r) => r.year === bmYr) ?? null;
      const latestRow = rows[rows.length - 1];

      let summaryText = `${sYr}~${eYr}년(${rows.length}개년) 한국 영화산업 결산 데이터를 불러왔습니다.`;
      if (latestRow && benchmarkRow && benchmarkRow.total_audience > 0) {
        const audRecovery = ((latestRow.total_audience / benchmarkRow.total_audience) * 100).toFixed(1);
        const salesRecovery = ((latestRow.total_sales / benchmarkRow.total_sales) * 100).toFixed(1);
        summaryText += ` ${bmYr}년 대비 ${latestRow.year}년 관객 회복률은 ${audRecovery}%(매출 회복률 ${salesRecovery}%), 100~500만 중박 영화는 ${latestRow.tier_mid_count}편(${bmYr}년 ${benchmarkRow.tier_mid_count}편)입니다.`;
      }

      const payload: YearlyOverviewPayload = {
        view: "yearly",
        startYear: sYr,
        endYear: eYr,
        benchmarkYear: bmYr,
        rows,
        benchmarkRow,
        dataRange,
      };

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: payload,
      };
    }
  );

  // 3. 월별·시즌성 박스오피스 추이 도구
  registerAppTool(
    server,
    "get_monthly_boxoffice",
    {
      title: "월별·시즌성 박스오피스 추이 조회",
      description:
        "테이블에 적재된 연도 범위(자동 감지) 중 지정 구간의 연·월별 총관객수, 총매출액, 상영 영화 수, 평균 티켓가(객단가), 한국/외국 영화 비중 및 비교 대상(2019년 정점, 황금기 13~19 평균, 전년도 등) 동월 비교 데이터를 집계합니다.",
      inputSchema: {
        startYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("조회 시작 연도 (미지정 시 최근 3개년 자동 적용)"),
        endYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("조회 종료 연도 (미지정 시 테이블 내 최신 연도 자동 적용)"),
        year: z
          .string()
          .optional()
          .describe("단일 연도(예: '2026') 또는 ALL/GOLDEN/PANDEMIC/ENDEMIC/RECENT5 (startYear/endYear 미지정 시 사용)"),
        compareTarget: z
          .string()
          .default("2019")
          .describe("동월 비교 대상 ('2019', 'GOLDEN_AVG', 'PREV_YEAR', 또는 연도 문자열 예: '2025')"),
        metric: z
          .enum(["audience", "sales", "movie_count", "atp"])
          .default("audience")
          .describe("기본 표시 지표 (audience: 관객수, sales: 매출액, movie_count: 상영 영화 수, atp: 평균 티켓가)"),
        displayMode: z
          .enum(["timeline", "yoy", "origin", "heatmap"])
          .optional()
          .describe("초기 차트 보기 모드 (timeline: 연속 추이, yoy: 동월 비교, origin: 국적별 비중, heatmap: 시즌성 히트맵)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ startYear, endYear, year, compareTarget, metric, displayMode }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);

      const cmpTrimmed = (compareTarget || "2019").trim();
      const cmpNumeric = Number(cmpTrimmed);
      const requestedYears = [
        ...(startYear !== undefined ? [startYear] : []),
        ...(endYear !== undefined ? [endYear] : []),
        ...extractRequestedYearsFromScope(year),
        ...(Number.isInteger(cmpNumeric) ? [cmpNumeric] : []),
      ];
      const dataRange = await resolveTableYearRange(bigquery, tableId, {
        requestedYears,
        maxBytesBilled: MAX_BYTES_BILLED,
      });

      const defaultEnd = dataRange.maxYear;
      const defaultStart = Math.max(dataRange.minYear, defaultEnd - 2);
      let sYr = defaultStart;
      let eYr = defaultEnd;
      if (startYear !== undefined || endYear !== undefined) {
        const clampedStart = clampYear(startYear ?? defaultStart, defaultStart, dataRange);
        const clampedEnd = clampYear(endYear ?? defaultEnd, defaultEnd, dataRange);
        sYr = Math.min(clampedStart, clampedEnd);
        eYr = Math.max(clampedStart, clampedEnd);
      } else if (year) {
        const resolved = resolveScopeDateRange(year, dataRange);
        sYr = resolved.startYear;
        eYr = resolved.endYear;
      } else if (displayMode === "heatmap") {
        sYr = dataRange.minYear;
        eYr = dataRange.maxYear;
      }

      const mainQuery = `
        SELECT
          EXTRACT(YEAR FROM \`날짜\`) AS year,
          EXTRACT(MONTH FROM \`날짜\`) AS month,
          SUM(\`관객수\`) AS total_audience,
          SUM(\`매출액\`) AS total_sales,
          COUNT(DISTINCT \`영화명\`) AS movie_count,
          ROUND(SAFE_DIVIDE(SUM(\`매출액\`), SUM(\`관객수\`))) AS avg_ticket_price,
          SUM(CASE WHEN \`대표국적\` = '한국' THEN \`관객수\` ELSE 0 END) AS korean_audience,
          SUM(CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`관객수\` ELSE 0 END) AS foreign_audience,
          SUM(CASE WHEN \`대표국적\` = '한국' THEN \`매출액\` ELSE 0 END) AS korean_sales,
          SUM(CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`매출액\` ELSE 0 END) AS foreign_sales,
          COUNT(DISTINCT CASE WHEN \`대표국적\` = '한국' THEN \`영화명\` END) AS korean_movie_count,
          COUNT(DISTINCT CASE WHEN IFNULL(\`대표국적\`, '') != '한국' THEN \`영화명\` END) AS foreign_movie_count
        FROM \`${tableId}\`
        WHERE \`날짜\` BETWEEN DATE(@startYear, 1, 1) AND DATE(@endYear, 12, 31)
        GROUP BY year, month
        ORDER BY year ASC, month ASC
      `;

      const [rawRows] = await bigquery.query({
        query: mainQuery,
        params: { startYear: sYr, endYear: eYr },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const rows = (rawRows as Record<string, unknown>[]).map(mapMonthlyRow);

      let compareRows: MonthlyCompareRow[] = [];
      const cmpNormalized = (compareTarget || "2019").trim().toUpperCase();

      if (cmpNormalized === "GOLDEN_AVG") {
        const goldenQuery = `
          WITH monthly_per_year AS (
            SELECT
              EXTRACT(YEAR FROM \`날짜\`) AS year,
              EXTRACT(MONTH FROM \`날짜\`) AS month,
              SUM(\`관객수\`) AS total_audience,
              SUM(\`매출액\`) AS total_sales,
              COUNT(DISTINCT \`영화명\`) AS movie_count
            FROM \`${tableId}\`
            WHERE \`날짜\` BETWEEN DATE(2013, 1, 1) AND DATE(2019, 12, 31)
            GROUP BY year, month
          )
          SELECT
            month,
            ROUND(AVG(total_audience)) AS total_audience,
            ROUND(AVG(total_sales)) AS total_sales,
            ROUND(AVG(movie_count)) AS movie_count,
            ROUND(SAFE_DIVIDE(SUM(total_sales), SUM(total_audience))) AS avg_ticket_price
          FROM monthly_per_year
          GROUP BY month
          ORDER BY month ASC
        `;
        const [goldenRaw] = await bigquery.query({
          query: goldenQuery,
          maximumBytesBilled: MAX_BYTES_BILLED,
        });
        compareRows = (goldenRaw as Record<string, unknown>[]).map((r) => ({
          month: toNumber(r.month),
          label: "황금기(13~19) 월평균",
          total_audience: toNumber(r.total_audience),
          total_sales: toNumber(r.total_sales),
          movie_count: toNumber(r.movie_count),
          avg_ticket_price: toNumber(r.avg_ticket_price),
        }));
      } else {
        const cmpYear =
          cmpNormalized === "PREV_YEAR"
            ? Math.max(dataRange.minYear, eYr - 1)
            : clampYear(Number(cmpNormalized), Math.min(2019, dataRange.maxYear), dataRange);
        const existingCmpRows = rows.filter((r) => r.year === cmpYear);
        if (existingCmpRows.length > 0) {
          compareRows = existingCmpRows.map((r) => ({
            month: r.month,
            label: `${cmpYear}년`,
            total_audience: r.total_audience,
            total_sales: r.total_sales,
            movie_count: r.movie_count,
            avg_ticket_price: r.avg_ticket_price,
          }));
        } else {
          const cmpQuery = `
            SELECT
              EXTRACT(MONTH FROM \`날짜\`) AS month,
              SUM(\`관객수\`) AS total_audience,
              SUM(\`매출액\`) AS total_sales,
              COUNT(DISTINCT \`영화명\`) AS movie_count,
              ROUND(SAFE_DIVIDE(SUM(\`매출액\`), SUM(\`관객수\`))) AS avg_ticket_price
            FROM \`${tableId}\`
            WHERE \`날짜\` BETWEEN DATE(@cmpYear, 1, 1) AND DATE(@cmpYear, 12, 31)
            GROUP BY month
            ORDER BY month ASC
          `;
          const [cmpRaw] = await bigquery.query({
            query: cmpQuery,
            params: { cmpYear },
            maximumBytesBilled: MAX_BYTES_BILLED,
          });
          compareRows = (cmpRaw as Record<string, unknown>[]).map((r) => ({
            month: toNumber(r.month),
            label: `${cmpYear}년`,
            total_audience: toNumber(r.total_audience),
            total_sales: toNumber(r.total_sales),
            movie_count: toNumber(r.movie_count),
            avg_ticket_price: toNumber(r.avg_ticket_price),
          }));
        }
      }

      const totalAudience = rows.reduce((sum, r) => sum + r.total_audience, 0);
      const totalSales = rows.reduce((sum, r) => sum + r.total_sales, 0);
      const rangeLabel = sYr === eYr ? `${sYr}년` : `${sYr}~${eYr}년`;

      const payload: MonthlyBoxofficePayload = {
        view: "monthly",
        startYear: sYr,
        endYear: eYr,
        compareTarget:
          cmpNormalized === "GOLDEN_AVG" || cmpNormalized === "PREV_YEAR"
            ? cmpNormalized
            : String(clampYear(Number(cmpNormalized), Math.min(2019, dataRange.maxYear), dataRange)),
        metric,
        displayMode,
        rows,
        compareRows,
        dataRange,
      };

      return {
        content: [
          {
            type: "text",
            text: `${rangeLabel} 월별 박스오피스 집계 데이터(${rows.length}개월, 총 관객수 ${formatNumberKo(totalAudience)}명, 총 매출액 ${formatNumberKo(totalSales)}원)를 불러왔습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 4. 연도/시대별 흥행 영화 Top 20 도구
  registerAppTool(
    server,
    "get_top_movies",
    {
      title: "흥행 영화 Top 20 조회 (연도·시대·국적별)",
      description:
        "특정 연도(테이블 내 전체 연도 자동 지원) 또는 시대 범위(ALL: 역대 전체, GOLDEN: 2013~2019, PANDEMIC: 2020~2022, ENDEMIC: 2023~최신연도, RECENT5: 최근 5년)의 관객수/매출액 상위 20개 영화와 Top 10 독식률, 100만 돌파 편수, 최대 스크린수·회당 관객수를 조회합니다.",
      inputSchema: {
        scope: z
          .string()
          .optional()
          .describe("조회 범위 (단일 연도 예: '2026', 구간 '2024-2026', 또는 'ALL', 'GOLDEN', 'PANDEMIC', 'ENDEMIC', 'RECENT5'. 미지정 시 최신 연도)"),
        year: z
          .string()
          .optional()
          .describe("하위 호환용 연도 파라미터 (전달 시 scope로 사용)"),
        metric: z
          .enum(["audience", "sales"])
          .default("audience")
          .describe("정렬 기준 (audience: 관객수, sales: 매출액)"),
        countryFilter: z
          .enum(["ALL", "KOREAN", "FOREIGN"])
          .default("ALL")
          .describe("국적 필터 (ALL: 전체, KOREAN: 한국영화, FOREIGN: 외국영화)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ scope, year, metric, countryFilter }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);
      const rawScope = year ?? scope;
      const dataRange = await resolveTableYearRange(bigquery, tableId, {
        requestedYears: extractRequestedYearsFromScope(rawScope),
        maxBytesBilled: MAX_BYTES_BILLED,
      });
      const resolved = resolveScopeDateRange(rawScope, dataRange);
      const orderColumn = metric === "audience" ? "year_audience" : "year_sales";
      const countryCond =
        countryFilter === "KOREAN"
          ? "AND `대표국적` = '한국'"
          : countryFilter === "FOREIGN"
            ? "AND IFNULL(`대표국적`, '') != '한국'"
            : "";

      const query = `
        WITH filtered AS (
          SELECT
            \`영화명\` AS movie_name,
            \`개봉일\` AS release_date,
            \`배급사\` AS distributor,
            \`대표국적\` AS country,
            \`장르\` AS genre,
            \`관객수\` AS audience,
            \`매출액\` AS sales,
            \`누적관객수\` AS cumulative_audience,
            \`스크린수\` AS screens,
            \`상영횟수\` AS screenings
          FROM \`${tableId}\`
          WHERE \`날짜\` BETWEEN DATE(@startYear, 1, 1) AND DATE(@endYear, 12, 31)
            ${countryCond}
        ),
        market AS (
          SELECT
            SUM(audience) AS market_audience,
            SUM(sales) AS market_sales,
            SUM(screenings) AS market_screenings
          FROM filtered
        ),
        movies AS (
          SELECT
            movie_name,
            release_date,
            ANY_VALUE(TRIM(SPLIT(COALESCE(NULLIF(TRIM(distributor), ''), '미상'), ',')[OFFSET(0)])) AS distributor,
            ANY_VALUE(country) AS country,
            ANY_VALUE(TRIM(SPLIT(COALESCE(NULLIF(TRIM(genre), ''), '미상'), ',')[OFFSET(0)])) AS genre,
            SUM(audience) AS year_audience,
            SUM(sales) AS year_sales,
            MAX(cumulative_audience) AS cumulative_audience,
            MAX(screens) AS max_screens,
            SUM(screenings) AS total_screenings
          FROM filtered
          GROUP BY movie_name, release_date
        ),
        ranked AS (
          SELECT
            *,
            ROW_NUMBER() OVER (ORDER BY ${orderColumn} DESC) AS rn
          FROM movies
        ),
        top_stats AS (
          SELECT
            COUNTIF(year_audience >= 1000000) AS over_1m_count,
            COUNTIF(year_audience >= 10000000) AS over_10m_count,
            SUM(CASE WHEN rn <= 10 THEN year_audience ELSE 0 END) AS top10_audience
          FROM ranked
        )
        SELECT
          r.movie_name,
          FORMAT_DATE('%Y-%m-%d', r.release_date) AS release_date,
          EXTRACT(YEAR FROM r.release_date) AS release_year,
          r.distributor,
          r.country,
          r.genre,
          r.year_audience,
          r.year_sales,
          r.cumulative_audience,
          r.max_screens,
          r.total_screenings,
          m.market_audience,
          m.market_sales,
          m.market_screenings,
          s.over_1m_count,
          s.over_10m_count,
          s.top10_audience
        FROM ranked r
        CROSS JOIN market m
        CROSS JOIN top_stats s
        WHERE r.rn <= 20
        ORDER BY r.rn ASC
      `;

      const [rawRows] = await bigquery.query({
        query,
        params: { startYear: resolved.startYear, endYear: resolved.endYear },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const typedRaw = rawRows as Record<string, unknown>[];
      const nameCounts = new Map<string, number>();
      for (const r of typedRaw) {
        const nm = toStringOrNull(r.movie_name) ?? "제목 미상";
        nameCounts.set(nm, (nameCounts.get(nm) ?? 0) + 1);
      }

      const first = typedRaw[0];
      const marketAudience = first ? toNumber(first.market_audience) : 0;
      const marketSales = first ? toNumber(first.market_sales) : 0;
      const marketScreenings = first ? toNumber(first.market_screenings) : 0;
      const top10Audience = first ? toNumber(first.top10_audience) : 0;
      const over1mCount = first ? toNumber(first.over_1m_count) : 0;
      const over10mCount = first ? toNumber(first.over_10m_count) : 0;
      const top10Share =
        marketAudience > 0 ? Number(((top10Audience / marketAudience) * 100).toFixed(1)) : 0;

      const rows: TopMovieRow[] = typedRaw.map((r) => {
        const movieName = toStringOrNull(r.movie_name) ?? "제목 미상";
        const releaseYear = r.release_year !== null && r.release_year !== undefined ? toNumber(r.release_year) : null;
        const hasDup = (nameCounts.get(movieName) ?? 0) > 1;
        const displayName = hasDup && releaseYear ? `${movieName} (${releaseYear})` : movieName;
        const yearAudience = toNumber(r.year_audience);
        const totalScreenings = toNumber(r.total_screenings);
        return {
          movie_name: movieName,
          display_name: displayName,
          release_date: toStringOrNull(r.release_date),
          distributor: toStringOrNull(r.distributor),
          country: toStringOrNull(r.country),
          genre: toStringOrNull(r.genre),
          year_audience: yearAudience,
          year_sales: toNumber(r.year_sales),
          cumulative_audience: toNumber(r.cumulative_audience),
          max_screens: toNumber(r.max_screens),
          total_screenings: totalScreenings,
          audience_per_screening:
            totalScreenings > 0 ? Number((yearAudience / totalScreenings).toFixed(1)) : 0,
          audience_share:
            marketAudience > 0 ? Number(((yearAudience / marketAudience) * 100).toFixed(2)) : 0,
          screening_share:
            marketScreenings > 0
              ? Number(((totalScreenings / marketScreenings) * 100).toFixed(2))
              : 0,
        };
      });

      const topMovie = rows[0];
      const filterLabel =
        countryFilter === "KOREAN" ? "한국영화 " : countryFilter === "FOREIGN" ? "외국영화 " : "";
      const summaryText = topMovie
        ? `${resolved.label} ${filterLabel}${metric === "audience" ? "관객수" : "매출액"} 기준 Top ${rows.length}입니다. 1위는 '${topMovie.display_name}'(${metric === "audience" ? `${formatNumberKo(topMovie.year_audience)}명` : `${formatNumberKo(topMovie.year_sales)}원`})이며 Top 10 독식률은 ${top10Share}%입니다.`
        : `${resolved.label} 조건에 해당하는 영화 데이터가 없습니다.`;

      const payload: TopMoviesPayload = {
        view: "top20",
        scope: resolved.scope,
        scopeLabel: resolved.label,
        metric,
        countryFilter,
        marketAudience,
        marketSales,
        top10Share,
        over1mCount,
        over10mCount,
        rows,
        dataRange,
      };

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: payload,
      };
    }
  );

  // 5. 영화명 검색 보조 도구 (주간 추이 자동완성 및 동명 영화 구분)
  registerAppTool(
    server,
    "search_movies",
    {
      title: "영화 제목 검색",
      description:
        "박스오피스 테이블 전체 기간에서 제목 부분 일치 검색을 수행해 후보 영화 목록(동명 영화 구분용 개봉연도 토큰 포함)을 반환합니다.",
      inputSchema: {
        query: z.string().trim().min(1).describe("검색할 영화 제목 키워드"),
        limit: z.coerce.number().int().min(1).max(30).default(12).describe("최대 반환 개수"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ query: searchQuery, limit }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);

      const sql = `
        SELECT
          \`영화명\` AS movie_name,
          FORMAT_DATE('%Y-%m-%d', \`개봉일\`) AS release_date,
          EXTRACT(YEAR FROM \`개봉일\`) AS release_year,
          SUM(\`관객수\`) AS total_audience,
          ANY_VALUE(\`대표국적\`) AS country,
          ANY_VALUE(TRIM(SPLIT(COALESCE(NULLIF(TRIM(\`배급사\`), ''), '미상'), ',')[OFFSET(0)])) AS distributor
        FROM \`${tableId}\`
        WHERE LOWER(\`영화명\`) LIKE CONCAT('%', LOWER(@searchQuery), '%')
        GROUP BY movie_name, release_date, release_year
        ORDER BY total_audience DESC
        LIMIT @limit
      `;

      const [rawRows] = await bigquery.query({
        query: sql,
        params: { searchQuery, limit },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const typedRaw = rawRows as Record<string, unknown>[];
      const dupCounter = new Map<string, number>();
      for (const r of typedRaw) {
        const nm = toStringOrNull(r.movie_name) ?? "";
        dupCounter.set(nm, (dupCounter.get(nm) ?? 0) + 1);
      }

      const candidates: MovieSearchCandidate[] = typedRaw.map((r) => {
        const movieName = toStringOrNull(r.movie_name) ?? "";
        const releaseYear =
          r.release_year !== null && r.release_year !== undefined ? toNumber(r.release_year) : null;
        const isDup = (dupCounter.get(movieName) ?? 0) > 1;
        return {
          movie_name: movieName,
          query_token: isDup && releaseYear ? `${movieName} (${releaseYear})` : movieName,
          release_date: toStringOrNull(r.release_date),
          release_year: releaseYear,
          total_audience: toNumber(r.total_audience),
          country: toStringOrNull(r.country),
          distributor: toStringOrNull(r.distributor),
        };
      });

      const payload: MovieSearchPayload = {
        kind: "search_result",
        query: searchQuery,
        candidates,
      };

      return {
        content: [
          {
            type: "text",
            text: `'${searchQuery}' 검색 결과 ${candidates.length}건의 영화를 찾았습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 6. 영화별 주간 관객수 추이 & 2주차 드롭률 분석 도구
  registerAppTool(
    server,
    "get_weekly_movie_trend",
    {
      title: "영화별 주간 관객수 추이 및 드롭률 비교",
      description:
        "최대 5개 영화(테이블 전체 기간)의 주간 관객수·누적관객·상영횟수 추이를 개봉 N주차(release_week, 7일 단위 1~12주차) 또는 달력 주차(calendar) 기준으로 비교하고 개봉 2주차 드롭률과 역주행 여부를 계산합니다.",
      inputSchema: {
        movies: z
          .array(z.string().trim().min(1))
          .min(1)
          .max(5)
          .describe("비교할 영화명 배열 (1~5개, 동명 구분 시 '영화명 (YYYY)' 형식 지원)"),
        alignMode: z
          .enum(["calendar", "release_week"])
          .default("release_week")
          .describe("정렬 기준 (release_week: 개봉일 기준 7일 단위 1~12주차, calendar: 달력 월요일 시작 주간)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ movies, alignMode }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);
      const uniqueMovies = Array.from(new Set(movies.map((m) => m.trim()).filter(Boolean))).slice(
        0,
        5
      );

      const summaryQuery = `
        WITH requested AS (
          SELECT
            token,
            COALESCE(TRIM(REGEXP_EXTRACT(token, r'^(.+?)\\s*\\(\\d{4}\\)$')), token) AS req_name,
            SAFE_CAST(REGEXP_EXTRACT(token, r'\\((\\d{4})\\)$') AS INT64) AS req_year
          FROM UNNEST(@movies) AS token
        ),
        movie_runs AS (
          SELECT
            r.token,
            t.\`영화명\` AS movie_name,
            t.\`개봉일\` AS release_date,
            SUM(t.\`관객수\`) AS total_audience,
            MAX(t.\`스크린수\`) AS max_screens,
            ANY_VALUE(t.\`대표국적\`) AS country,
            ANY_VALUE(TRIM(SPLIT(COALESCE(NULLIF(TRIM(t.\`배급사\`), ''), '미상'), ',')[OFFSET(0)])) AS distributor
          FROM requested r
          JOIN \`${tableId}\` t
            ON t.\`영화명\` = r.req_name
           AND (r.req_year IS NULL OR EXTRACT(YEAR FROM t.\`개봉일\`) = r.req_year)
          WHERE t.\`개봉일\` IS NOT NULL
          GROUP BY r.token, movie_name, release_date
        )
        SELECT * EXCEPT(rn)
        FROM (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY token ORDER BY total_audience DESC, release_date ASC) AS rn
          FROM movie_runs
        )
        WHERE rn = 1
      `;

      const trendQuery =
        alignMode === "release_week"
          ? `
            WITH requested AS (
              SELECT
                token,
                COALESCE(TRIM(REGEXP_EXTRACT(token, r'^(.+?)\\s*\\(\\d{4}\\)$')), token) AS req_name,
                SAFE_CAST(REGEXP_EXTRACT(token, r'\\((\\d{4})\\)$') AS INT64) AS req_year
              FROM UNNEST(@movies) AS token
            ),
            movie_runs AS (
              SELECT
                r.token,
                t.\`영화명\` AS movie_name,
                t.\`개봉일\` AS release_date,
                SUM(t.\`관객수\`) AS total_audience
              FROM requested r
              JOIN \`${tableId}\` t
                ON t.\`영화명\` = r.req_name
               AND (r.req_year IS NULL OR EXTRACT(YEAR FROM t.\`개봉일\`) = r.req_year)
              WHERE t.\`개봉일\` IS NOT NULL
              GROUP BY r.token, movie_name, release_date
            ),
            primary_runs AS (
              SELECT token, movie_name, release_date
              FROM (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY token ORDER BY total_audience DESC, release_date ASC) AS rn
                FROM movie_runs
              )
              WHERE rn = 1
            ),
            weekly_agg AS (
              SELECT
                pr.token AS movie_name,
                DIV(DATE_DIFF(t.\`날짜\`, pr.release_date, DAY), 7) AS week_idx,
                SUM(t.\`관객수\`) AS weekly_audience,
                SUM(t.\`매출액\`) AS weekly_sales,
                SUM(t.\`상영횟수\`) AS weekly_screenings,
                MAX(t.\`스크린수\`) AS max_screens,
                MAX(t.\`누적관객수\`) AS cumulative_audience
              FROM primary_runs pr
              JOIN \`${tableId}\` t
                ON t.\`영화명\` = pr.movie_name
               AND t.\`개봉일\` = pr.release_date
              WHERE DATE_DIFF(t.\`날짜\`, pr.release_date, DAY) BETWEEN 0 AND 83
              GROUP BY movie_name, week_idx
            )
            SELECT
              movie_name,
              CAST(week_idx AS STRING) AS week_key,
              weekly_audience,
              weekly_sales,
              weekly_screenings,
              max_screens,
              cumulative_audience,
              SUM(weekly_audience) OVER (PARTITION BY movie_name ORDER BY week_idx ASC) AS run_cumulative_audience
            FROM weekly_agg
            ORDER BY week_idx ASC, movie_name ASC
          `
          : `
            WITH requested AS (
              SELECT
                token,
                COALESCE(TRIM(REGEXP_EXTRACT(token, r'^(.+?)\\s*\\(\\d{4}\\)$')), token) AS req_name,
                SAFE_CAST(REGEXP_EXTRACT(token, r'\\((\\d{4})\\)$') AS INT64) AS req_year
              FROM UNNEST(@movies) AS token
            ),
            movie_runs AS (
              SELECT
                r.token,
                t.\`영화명\` AS movie_name,
                t.\`개봉일\` AS release_date,
                SUM(t.\`관객수\`) AS total_audience
              FROM requested r
              JOIN \`${tableId}\` t
                ON t.\`영화명\` = r.req_name
               AND (r.req_year IS NULL OR EXTRACT(YEAR FROM t.\`개봉일\`) = r.req_year)
              WHERE t.\`개봉일\` IS NOT NULL
              GROUP BY r.token, movie_name, release_date
            ),
            primary_runs AS (
              SELECT token, movie_name, release_date
              FROM (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY token ORDER BY total_audience DESC, release_date ASC) AS rn
                FROM movie_runs
              )
              WHERE rn = 1
            ),
            weekly_agg AS (
              SELECT
                pr.token AS movie_name,
                FORMAT_DATE('%Y-%m-%d', DATE_TRUNC(t.\`날짜\`, WEEK(MONDAY))) AS week_key,
                SUM(t.\`관객수\`) AS weekly_audience,
                SUM(t.\`매출액\`) AS weekly_sales,
                SUM(t.\`상영횟수\`) AS weekly_screenings,
                MAX(t.\`스크린수\`) AS max_screens,
                MAX(t.\`누적관객수\`) AS cumulative_audience
              FROM primary_runs pr
              JOIN \`${tableId}\` t
                ON t.\`영화명\` = pr.movie_name
               AND t.\`개봉일\` = pr.release_date
              WHERE DATE_DIFF(t.\`날짜\`, pr.release_date, DAY) BETWEEN -7 AND 180
              GROUP BY movie_name, week_key
            )
            SELECT
              movie_name,
              week_key,
              weekly_audience,
              weekly_sales,
              weekly_screenings,
              max_screens,
              cumulative_audience,
              SUM(weekly_audience) OVER (PARTITION BY movie_name ORDER BY week_key ASC) AS run_cumulative_audience
            FROM weekly_agg
            ORDER BY week_key ASC, movie_name ASC
          `;

      const [[rawSummaryRows], [rawTrendRows], dataRange] = await Promise.all([
        bigquery.query({
          query: summaryQuery,
          params: { movies: uniqueMovies },
          maximumBytesBilled: MAX_BYTES_BILLED,
        }),
        bigquery.query({
          query: trendQuery,
          params: { movies: uniqueMovies },
          maximumBytesBilled: MAX_BYTES_BILLED,
        }),
        resolveTableYearRange(bigquery, tableId, {
          maxBytesBilled: MAX_BYTES_BILLED,
        }).catch(() => undefined),
      ]);

      const rows: WeeklyTrendRow[] = (rawTrendRows as Record<string, unknown>[]).map((r) => ({
        movie_name: toStringOrNull(r.movie_name) ?? "",
        week_key: toStringOrNull(r.week_key) ?? "",
        weekly_audience: toNumber(r.weekly_audience),
        weekly_sales: toNumber(r.weekly_sales),
        weekly_screenings: toNumber(r.weekly_screenings),
        max_screens: toNumber(r.max_screens),
        cumulative_audience: toNumber(r.cumulative_audience),
        run_cumulative_audience: toNumber(r.run_cumulative_audience),
      }));

      const summaries: MovieRunSummary[] = uniqueMovies.map((token) => {
        const meta = (rawSummaryRows as Record<string, unknown>[]).find(
          (r) => toStringOrNull(r.token) === token
        );
        const movieRows = rows.filter((r) => r.movie_name === token);
        const orderedRows =
          alignMode === "release_week"
            ? [...movieRows].sort((a, b) => Number(a.week_key) - Number(b.week_key))
            : [...movieRows].sort((a, b) => a.week_key.localeCompare(b.week_key));

        const w1 = orderedRows[0]?.weekly_audience ?? 0;
        const w2 = orderedRows[1]?.weekly_audience ?? 0;
        const dropRateW2 =
          orderedRows.length >= 2 && w1 > 0
            ? Number((((w2 - w1) / w1) * 100).toFixed(1))
            : null;

        let peakRow = orderedRows[0];
        let hasRebound = false;
        for (let i = 0; i < orderedRows.length; i++) {
          const cur = orderedRows[i];
          if (peakRow && cur.weekly_audience > peakRow.weekly_audience) {
            peakRow = cur;
          }
          if (
            i >= 1 &&
            cur.weekly_audience > orderedRows[i - 1].weekly_audience &&
            cur.weekly_audience >= w1 * 0.2
          ) {
            hasRebound = true;
          }
        }

        const releaseDateStr = meta?.release_date
          ? toStringOrNull(meta.release_date)?.slice(0, 10) ?? null
          : null;

        return {
          movie_name: token,
          release_date: releaseDateStr,
          country: meta ? toStringOrNull(meta.country) : null,
          distributor: meta ? toStringOrNull(meta.distributor) : null,
          total_audience: meta ? toNumber(meta.total_audience) : 0,
          max_screens: meta ? toNumber(meta.max_screens) : 0,
          week1_audience: w1,
          week2_audience: w2,
          drop_rate_w2: dropRateW2,
          peak_week: peakRow
            ? alignMode === "release_week"
              ? `개봉 ${Number(peakRow.week_key) + 1}주차`
              : peakRow.week_key
            : "-",
          is_reverse_run: Boolean(hasRebound || (dropRateW2 !== null && dropRateW2 >= -15)),
        };
      });

      const payload: WeeklyMovieTrendPayload = {
        view: "weekly",
        movies: uniqueMovies,
        alignMode,
        rows,
        summaries,
        dataRange,
      };

      return {
        content: [
          {
            type: "text",
            text: `${uniqueMovies.join(", ")}의 주간 관객수 추이(${alignMode === "release_week" ? "개봉 1~12주차 정렬" : "달력 주차 정렬"}, 데이터 ${rows.length}건)를 조회했습니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 7. 배급사 · 장르 · 국적 · 등급 점유율 및 다년도 추이 도구
  registerAppTool(
    server,
    "get_distributor_share",
    {
      title: "배급사·장르·국적·등급별 점유율 및 장기 추이 조회",
      description:
        "특정 연도 또는 기간의 배급사·장르·대표국적·관람등급별 관객/매출/상영 점유율과 효율 격차(관객점유율-상영점유율), 회당 관객수, 또는 테이블 내 전체 연도(자동 감지) 다년도 점유율 지각변동을 집계합니다.",
      inputSchema: {
        mode: z
          .enum(["snapshot", "trend"])
          .default("snapshot")
          .describe("조회 모드 (snapshot: 단일 기간 도넛·상세표, trend: 다년도 점유율 시계열 추이)"),
        scope: z
          .string()
          .optional()
          .describe("스냅샷 모드 조회 범위 (단일 연도 예: '2026', 구간 '2024-2026', 또는 'ALL', 'GOLDEN', 'PANDEMIC', 'ENDEMIC', 'RECENT5'. 미지정 시 최신 연도)"),
        year: z
          .string()
          .optional()
          .describe("하위 호환용 연도 파라미터 (전달 시 scope로 사용)"),
        startYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("추이 모드 시작 연도 (미지정 시 테이블 내 최초 연도)"),
        endYear: z.coerce
          .number()
          .int()
          .min(YEAR_INPUT_MIN)
          .max(YEAR_INPUT_MAX)
          .optional()
          .describe("추이 모드 종료 연도 (미지정 시 테이블 내 최신 연도)"),
        groupBy: z
          .enum(["distributor", "genre", "country", "rating"])
          .default("distributor")
          .describe("집계 기준 (distributor: 배급사, genre: 장르, country: 대표국적, rating: 관람등급)"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: UI_RESOURCE_URI } },
    },
    async ({ mode, scope, year, startYear, endYear, groupBy }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);
      const groupExpr = getGroupColumnSql(groupBy);
      const labelMap: Record<ShareGroupByOption, string> = {
        distributor: "배급사",
        genre: "장르",
        country: "대표국적",
        rating: "관람등급",
      };
      const label = labelMap[groupBy];

      const rawScope = year ?? scope;
      const requestedYears = [
        ...(startYear !== undefined ? [startYear] : []),
        ...(endYear !== undefined ? [endYear] : []),
        ...extractRequestedYearsFromScope(rawScope),
      ];
      const dataRange = await resolveTableYearRange(bigquery, tableId, {
        requestedYears,
        maxBytesBilled: MAX_BYTES_BILLED,
      });

      const resolved = resolveScopeDateRange(rawScope, dataRange);
      const clampedStart = clampYear(startYear ?? dataRange.minYear, dataRange.minYear, dataRange);
      const clampedEnd = clampYear(endYear ?? dataRange.maxYear, dataRange.maxYear, dataRange);
      const trendStart = Math.min(clampedStart, clampedEnd);
      const trendEnd = Math.max(clampedStart, clampedEnd);
      const qStartYear = mode === "trend" ? trendStart : resolved.startYear;
      const qEndYear = mode === "trend" ? trendEnd : resolved.endYear;

      const snapshotQuery = `
        WITH base AS (
          SELECT
            ${groupExpr} AS group_name,
            COUNT(DISTINCT \`영화명\`) AS movie_count,
            SUM(\`관객수\`) AS total_audience,
            SUM(\`매출액\`) AS total_sales,
            SUM(\`상영횟수\`) AS total_screenings
          FROM \`${tableId}\`
          WHERE \`날짜\` BETWEEN DATE(@startYear, 1, 1) AND DATE(@endYear, 12, 31)
          GROUP BY group_name
        ),
        ranked AS (
          SELECT
            *,
            ROW_NUMBER() OVER (ORDER BY total_audience DESC) AS rn
          FROM base
        ),
        bucketed AS (
          SELECT
            CASE WHEN rn <= 10 THEN group_name ELSE '기타' END AS name,
            CASE WHEN rn <= 10 THEN rn ELSE 11 END AS sort_order,
            movie_count,
            total_audience,
            total_sales,
            total_screenings
          FROM ranked
        )
        SELECT
          name,
          MIN(sort_order) AS sort_order,
          SUM(movie_count) AS movie_count,
          SUM(total_audience) AS total_audience,
          SUM(total_sales) AS total_sales,
          SUM(total_screenings) AS total_screenings
        FROM bucketed
        GROUP BY name
        ORDER BY sort_order ASC, total_audience DESC
      `;

      const [rawSnapshot] = await bigquery.query({
        query: snapshotQuery,
        params: { startYear: qStartYear, endYear: qEndYear },
        maximumBytesBilled: MAX_BYTES_BILLED,
      });

      const baseRows = (rawSnapshot as Record<string, unknown>[]).map((r) => ({
        name: toStringOrNull(r.name) ?? "미상",
        movie_count: toNumber(r.movie_count),
        total_audience: toNumber(r.total_audience),
        total_sales: toNumber(r.total_sales),
        total_screenings: toNumber(r.total_screenings),
      }));

      const totalAudience = baseRows.reduce((sum, r) => sum + r.total_audience, 0);
      const totalSales = baseRows.reduce((sum, r) => sum + r.total_sales, 0);
      const totalScreenings = baseRows.reduce((sum, r) => sum + r.total_screenings, 0);

      const rows: DistributorShareRow[] = baseRows.map((r) => {
        const audienceShare =
          totalAudience > 0 ? Number(((r.total_audience / totalAudience) * 100).toFixed(2)) : 0;
        const salesShare =
          totalSales > 0 ? Number(((r.total_sales / totalSales) * 100).toFixed(2)) : 0;
        const screeningShare =
          totalScreenings > 0
            ? Number(((r.total_screenings / totalScreenings) * 100).toFixed(2))
            : 0;
        return {
          ...r,
          audience_share: audienceShare,
          sales_share: salesShare,
          screening_share: screeningShare,
          efficiency_gap: Number((audienceShare - screeningShare).toFixed(2)),
          avg_ticket_price: r.total_audience > 0 ? Math.round(r.total_sales / r.total_audience) : 0,
        };
      });

      let trendSeries: string[] | undefined;
      let trendRows: DistributorTrendRow[] | undefined;

      if (mode === "trend") {
        const trendQuery = `
          WITH per_year_group AS (
            SELECT
              EXTRACT(YEAR FROM \`날짜\`) AS year,
              ${groupExpr} AS group_name,
              SUM(\`관객수\`) AS aud
            FROM \`${tableId}\`
            WHERE \`날짜\` BETWEEN DATE(@startYear, 1, 1) AND DATE(@endYear, 12, 31)
            GROUP BY year, group_name
          ),
          overall_rank AS (
            SELECT
              group_name,
              SUM(aud) AS total_aud,
              ROW_NUMBER() OVER (ORDER BY SUM(aud) DESC) AS rn
            FROM per_year_group
            GROUP BY group_name
          ),
          top_groups AS (
            SELECT group_name, rn
            FROM overall_rank
            WHERE rn <= 7
          ),
          bucketed AS (
            SELECT
              p.year,
              COALESCE(tg.group_name, '기타') AS name,
              COALESCE(tg.rn, 8) AS sort_order,
              SUM(p.aud) AS aud
            FROM per_year_group p
            LEFT JOIN top_groups tg ON p.group_name = tg.group_name
            GROUP BY p.year, name, sort_order
          ),
          year_totals AS (
            SELECT year, SUM(aud) AS yr_aud
            FROM bucketed
            GROUP BY year
          )
          SELECT
            b.year,
            b.name,
            b.sort_order,
            b.aud,
            ROUND(SAFE_DIVIDE(b.aud, y.yr_aud) * 100, 2) AS share_pct
          FROM bucketed b
          JOIN year_totals y ON b.year = y.year
          ORDER BY b.year ASC, b.sort_order ASC
        `;

        const [rawTrend] = await bigquery.query({
          query: trendQuery,
          params: { startYear: trendStart, endYear: trendEnd },
          maximumBytesBilled: MAX_BYTES_BILLED,
        });

        const seriesOrder = new Map<string, number>();
        const yearMap = new Map<number, DistributorTrendRow>();
        for (const r of rawTrend as Record<string, unknown>[]) {
          const yr = toNumber(r.year);
          const nm = toStringOrNull(r.name) ?? "기타";
          const sortOrd = toNumber(r.sort_order);
          const aud = toNumber(r.aud);
          const pct = toNumber(r.share_pct);

          if (!seriesOrder.has(nm)) {
            seriesOrder.set(nm, sortOrd);
          }
          let entry = yearMap.get(yr);
          if (!entry) {
            entry = { year: yr, shares: {}, audiences: {} };
            yearMap.set(yr, entry);
          }
          entry.shares[nm] = pct;
          entry.audiences[nm] = aud;
        }

        trendSeries = Array.from(seriesOrder.entries())
          .sort((a, b) => a[1] - b[1])
          .map(([name]) => name);
        trendRows = Array.from(yearMap.values()).sort((a, b) => a.year - b.year);
      }

      const leader = rows[0];
      const effectiveLabel = mode === "trend" ? `${trendStart}~${trendEnd}년` : resolved.label;
      const summaryText = leader
        ? `${effectiveLabel} ${label}별 ${mode === "trend" ? "장기 점유율 추이" : "점유율"}(누적 1위: '${leader.name}' ${leader.audience_share}%, ${formatNumberKo(leader.total_audience)}명)입니다.`
        : `${effectiveLabel} ${label}별 집계 데이터가 없습니다.`;

      const payload: DistributorSharePayload = {
        view: "share",
        mode,
        scope: mode === "trend" ? `${trendStart}-${trendEnd}` : resolved.scope,
        scopeLabel: effectiveLabel,
        startYear: qStartYear,
        endYear: qEndYear,
        groupBy,
        totalAudience,
        totalSales,
        totalScreenings,
        rows,
        trendSeries,
        trendRows,
        dataRange,
      };

      return {
        content: [{ type: "text", text: summaryText }],
        structuredContent: payload,
      };
    }
  );

  // 8. 자유 분석용 동적 BigQuery SQL + 차트 도구
  registerAppTool(
    server,
    "analyze_custom_boxoffice",
    {
      title: "맞춤 박스오피스 자유 분석 및 시각화",
      description: [
        "테이블에 적재된 전체 연도 범위의 박스오피스 데이터를 대상으로 정형 메뉴에 없는 다양한 질문(상영 영화 수 추이, 관람등급별 비교, 요일별 패턴, 감독/배우별 흥행, 스크린수 효율, 객단가 변화 등)을 읽기 전용 BigQuery SQL로 집계하고 즉시 차트로 렌더링합니다.",
        "규칙: (1) SELECT 또는 WITH로 시작하는 단일 쿼리만 작성하세요. (2) FROM 절에는 반드시 `{{TABLE}}` 플레이스홀더를 사용하세요. (3) 한글 컬럼명은 반드시 백틱(`)으로 감싸세요. (4) 집계 결과를 최대 200행 이하로 LIMIT하세요. (5) GROUP BY 집계 후 윈도우 함수(ROW_NUMBER, RANK, SUM OVER 등)로 순위·비율을 구할 때는 반드시 다중 CTE(`WITH step1 AS (... GROUP BY ...), step2 AS (... ROW_NUMBER() OVER (...) FROM step1) SELECT ... FROM step2`)로 단계를 분리하고, GROUP BY하지 않은 원본 컬럼(`날짜` 등)을 윈도우 함수에서 직접 참조하지 마세요.",
        "사용 가능 컬럼(24개): `날짜`(DATE, 테이블 내 적재된 전체 연도), `순위`(INT), `영화명`(STRING), `개봉일`(DATE), `매출액`(INT), `매출액점유율`(FLOAT), `매출액증감_전일대비`(INT), `매출액증감율_전일대비`(FLOAT), `누적매출액`(FLOAT), `관객수`(INT), `관객수증감_전일대비`(INT), `관객수증감율_전일대비`(FLOAT), `누적관객수`(INT), `스크린수`(INT), `상영횟수`(INT), `대표국적`(STRING), `국적`(STRING), `제작사`(STRING), `배급사`(STRING), `등급`(STRING), `장르`(STRING), `감독`(STRING), `배우`(STRING).",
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
      const startedAt = Date.now();
      try {
        const tableId = getTableId();
        const bigquery = getBigQueryClient(tableId);
        const preparedSql = validateAndPrepareCustomSql(sql, tableId);

        const [[rawRows], dataRange] = await Promise.all([
          bigquery.query({
            query: preparedSql,
            maximumBytesBilled: MAX_BYTES_BILLED,
          }),
          resolveTableYearRange(bigquery, tableId, {
            maxBytesBilled: MAX_BYTES_BILLED,
          }).catch(() => undefined),
        ]);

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
          dataRange,
        };

        logToolAudit({
          tool: "analyze_custom_boxoffice",
          authMode: "service_account",
          status: "success",
          durationMs: Date.now() - startedAt,
          rowCount: rows.length,
        });

        return {
          content: [
            {
              type: "text",
              text: `'${title}' 맞춤 분석 결과 ${rows.length}건을 조회하여 ${chartType} 차트로 표시했습니다.`,
            },
          ],
          structuredContent: payload,
        };
      } catch (err) {
        logToolAudit({
          tool: "analyze_custom_boxoffice",
          authMode: "service_account",
          status: "error",
          durationMs: Date.now() - startedAt,
          errorType: err instanceof Error ? err.name : "Error",
        });
        throw err;
      }
    }
  );

  // 9. 테이블 연도 범위 자동 감지 조회 (UI 전용)
  registerAppTool(
    server,
    "get_data_range",
    {
      title: "BigQuery 테이블 연도 범위 조회",
      description:
        "BigQuery 박스오피스 테이블의 데이터 변경 여부를 감지하고 현재 조회 가능한 최소/최대 연도 범위를 반환합니다.",
      inputSchema: {
        forceRefresh: z.boolean().optional().describe("캐시를 무시하고 즉시 BigQuery에서 최신 연도 범위를 다시 확인"),
      },
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: {
        ui: {
          resourceUri: UI_RESOURCE_URI,
          visibility: ["app"],
        },
      },
    },
    async ({ forceRefresh }) => {
      const tableId = getTableId();
      const bigquery = getBigQueryClient(tableId);
      const dataRange = await resolveTableYearRange(bigquery, tableId, {
        forceRefresh: Boolean(forceRefresh),
        maxBytesBilled: MAX_BYTES_BILLED,
      });
      const payload: DataRangePayload = {
        kind: "data_range",
        dataRange,
      };
      return {
        content: [
          {
            type: "text",
            text: `조회 가능한 박스오피스 데이터 범위는 ${dataRange.minYear}~${dataRange.maxYear}년${dataRange.latestDate ? ` (최신 일자: ${dataRange.latestDate})` : ""}입니다.`,
          },
        ],
        structuredContent: payload,
      };
    }
  );

  // 10. Google Sheets 내보내기 설정 조회 (UI 전용)
  registerAppTool(
    server,
    "get_export_config",
    {
      title: "Google Sheets 내보내기 기본 설정 조회",
      description: "서버 환경변수(GOOGLE_SPREADSHEET_ID)에 기본 시트가 지정되어 있는지 확인합니다.",
      inputSchema: {},
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: {
        ui: {
          resourceUri: UI_RESOURCE_URI,
          visibility: ["app"],
        },
      },
    },
    async () => {
      const cfg = getExportConfig(Boolean(context?.userAccessToken));
      return {
        content: [
          {
            type: "text",
            text:
              cfg.authMode === "user_oauth"
                ? "로그인한 사용자 Google OAuth 계정으로 내 Google Drive에 시트를 저장합니다."
                : cfg.hasDefaultSpreadsheet
                  ? `기본 Google Sheets(${cfg.defaultSpreadsheetHint})가 설정되어 있습니다.`
                  : "기본 Google Sheets가 지정되지 않아 새 스프레드시트 생성 또는 직접 URL 입력 모드로 동작합니다.",
          },
        ],
        structuredContent: cfg,
      };
    }
  );

  // 10. BigQuery 조회 결과 + 그래프를 Google Sheets로 저장
  registerAppTool(
    server,
    "export_to_google_sheet",
    {
      title: "Google Sheets로 결과 및 차트 저장",
      description:
        "현재 조회된 박스오피스 테이블 데이터와 화면 그래프를 Google Sheets(새 탭 추가 또는 새 스프레드시트 생성)에 저장하고 네이티브 Google Sheets 차트(또는 히트맵 서식)를 함께 생성합니다.",
      inputSchema: sheetExportInputZodShape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: UI_RESOURCE_URI,
          visibility: ["model", "app"],
        },
      },
    },
    async (args) => {
      const startedAt = Date.now();
      const authMode = context?.userAccessToken ? "user_oauth" : "server_default";
      try {
        const result = await exportToGoogleSheet(args, {
          userAccessToken: context?.userAccessToken,
        });
        const actionLabel =
          result.mode === "appended_tab"
            ? `기존 스프레드시트에 '${result.sheetTitle}' 탭을 추가`
            : `새 스프레드시트 '${args.title}'('${result.sheetTitle}' 탭)을 생성`;
        const chartLabel = result.chartCreated
          ? `네이티브 차트(${result.chartKind}) 포함`
          : "테이블 데이터 저장";

        logToolAudit({
          tool: "export_to_google_sheet",
          authMode,
          status: "success",
          durationMs: Date.now() - startedAt,
          rowCount: result.rowCount,
          mode: result.mode,
        });

        return {
          content: [
            {
              type: "text",
              text: `Google Sheets 저장 완료 (${actionLabel}, ${result.rowCount}행, ${chartLabel}): ${result.spreadsheetUrl}`,
            },
          ],
          structuredContent: result,
        };
      } catch (err) {
        logToolAudit({
          tool: "export_to_google_sheet",
          authMode,
          status: "error",
          durationMs: Date.now() - startedAt,
          errorType: err instanceof Error ? err.name : "Error",
        });
        throw err;
      }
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
  app.disable("x-powered-by");
  app.use((_req: Request, res: Response, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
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
    let cachedYearRange = null;
    try {
      if (process.env.BQ_TABLE_ID) {
        cachedYearRange = getCachedYearRange(getTableId());
      }
    } catch {
      cachedYearRange = null;
    }
    res.json({
      status: "ok",
      service: "korea-boxoffice-mcp-app",
      tableConfigured: Boolean(process.env.BQ_TABLE_ID),
      cachedYearRange,
    });
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    const userAccessToken = extractUserOAuthAccessToken(req.headers.authorization);
    const server = createMcpServer({ userAccessToken });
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
