import { GoogleAuth, OAuth2Client } from "google-auth-library";
import { z } from "zod";
import type {
  ExportConfigPayload,
  SheetChartKind,
  SheetChartSpec,
  SheetExportResult,
  SheetExportSpec,
  SheetExtraSection,
  SheetNumberFormatKind,
} from "./types.js";

const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3/files";
const DEFAULT_SERIES_PALETTE = [
  "#2563eb",
  "#e11d48",
  "#10b981",
  "#f59e0b",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
];

const sheetNumberFormatZod = z.enum([
  "text",
  "integer",
  "decimal",
  "currency",
  "percent_point",
]);

const sheetChartSeriesZod = z.object({
  columnIndex: z.coerce.number().int().min(0),
  label: z.string().min(1),
  seriesType: z.enum(["COLUMN", "LINE", "AREA"]).optional(),
  targetAxis: z.enum(["LEFT_AXIS", "RIGHT_AXIS"]).optional(),
  colorHex: z.string().optional(),
  dashed: z.boolean().optional(),
});

const sheetCellZod = z.union([z.string().max(10000), z.number(), z.null()]);

const sheetChartSpecZod = z.object({
  kind: z.enum(["COLUMN", "BAR", "LINE", "COMBO", "PIE", "DOUGHNUT", "HEATMAP", "NONE"]),
  title: z.string().min(1).max(160),
  stackedType: z.enum(["NOT_STACKED", "STACKED", "PERCENT_STACKED"]).optional(),
  domainColumnIndex: z.coerce.number().int().min(0).optional(),
  xAxisTitle: z.string().max(120).optional(),
  leftAxisTitle: z.string().max(120).optional(),
  rightAxisTitle: z.string().max(120).optional(),
  series: z.array(sheetChartSeriesZod).max(20).default([]),
  heatmapRange: z
    .object({
      startCol: z.coerce.number().int().min(0),
      endCol: z.coerce.number().int().min(1),
      colorHex: z.string().optional(),
    })
    .optional(),
});

const sheetExtraSectionZod = z.object({
  title: z.string().min(1).max(160),
  headers: z.array(z.string().max(120)).min(1).max(50),
  rows: z.array(z.array(sheetCellZod).max(50)).max(200),
});

export const sheetExportInputZodShape = {
  title: z.string().trim().min(1).max(160).describe("문서 또는 차트 대표 제목"),
  sheetName: z.string().trim().max(100).optional().describe("생성할 시트 탭 이름"),
  subtitle: z.string().trim().max(300).optional().describe("부가 설명"),
  spreadsheetId: z
    .string()
    .trim()
    .max(300)
    .optional()
    .describe("기존 Google Spreadsheet URL 또는 ID (생략 시 환경변수 또는 새 스프레드시트 생성)"),
  includeChart: z
    .boolean()
    .default(true)
    .describe("화면에서 보고 있는 그래프를 Google Sheets 네이티브 차트로 함께 생성할지 여부"),
  headers: z.array(z.string().max(120)).min(1).max(50).describe("테이블 헤더 열 이름 배열"),
  rows: z
    .array(z.array(sheetCellZod).max(50))
    .max(2000)
    .describe("테이블 데이터 행 배열"),
  columnFormats: z.array(sheetNumberFormatZod).max(50).optional().describe("열별 숫자 서식"),
  chart: sheetChartSpecZod.optional().describe("Google Sheets 네이티브 차트 사양"),
  extraSection: sheetExtraSectionZod.optional().describe("하단 보조 요약 테이블 또는 SQL 섹션"),
};

export interface ExportToGoogleSheetInput extends SheetExportSpec {
  spreadsheetId?: string;
  includeChart?: boolean;
}

export function parseSpreadsheetId(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{15,}$/.test(trimmed)) {
    return trimmed;
  }

  throw new Error(
    "유효한 Google Sheets URL 또는 스프레드시트 ID를 입력해 주세요. (예: https://docs.google.com/spreadsheets/d/...)"
  );
}

function formatSeoulTimestampSuffix(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";

  return `_${getPart("month")}${getPart("day")}_${getPart("hour")}${getPart("minute")}${getPart("second")}`;
}

export function sanitizeSheetTitle(raw: string, appendTimestamp: boolean): string {
  const cleaned = raw
    .replace(/[\[\]\*\?:\/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const base = (cleaned || "박스오피스_분석").slice(0, 75).trim();
  if (!appendTimestamp) {
    return (base || "박스오피스_분석").slice(0, 100);
  }

  const suffix = formatSeoulTimestampSuffix();
  const maxBaseLen = Math.max(1, 100 - suffix.length);
  return `${base.slice(0, maxBaseLen).trim() || "박스오피스_분석"}${suffix}`;
}

export function hexToRgbColor(hex: string): { red: number; green: number; blue: number } {
  const match = hex.trim().match(/^#?([0-9a-fA-F]{6})$/);
  const normalized = match ? match[1] : "2563eb";
  const r = parseInt(normalized.slice(0, 2), 16) / 255;
  const g = parseInt(normalized.slice(2, 4), 16) / 255;
  const b = parseInt(normalized.slice(4, 6), 16) / 255;
  return {
    red: Number(r.toFixed(4)),
    green: Number(g.toFixed(4)),
    blue: Number(b.toFixed(4)),
  };
}

function lightenRgbColor(
  color: { red: number; green: number; blue: number },
  ratioToWhite = 0.6
): { red: number; green: number; blue: number } {
  return {
    red: Number((color.red + (1 - color.red) * ratioToWhite).toFixed(4)),
    green: Number((color.green + (1 - color.green) * ratioToWhite).toFixed(4)),
    blue: Number((color.blue + (1 - color.blue) * ratioToWhite).toFixed(4)),
  };
}

function columnNumberToLetter(colCount: number): string {
  let n = Math.max(1, colCount);
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function getNumberFormatPattern(kind: SheetNumberFormatKind): {
  type: "NUMBER" | "CURRENCY" | "PERCENT" | "TEXT";
  pattern: string;
} | null {
  switch (kind) {
    case "integer":
      return { type: "NUMBER", pattern: "#,##0" };
    case "decimal":
      return { type: "NUMBER", pattern: "#,##0.0" };
    case "currency":
      return { type: "CURRENCY", pattern: '#,##0"원"' };
    case "percent_point":
      return { type: "NUMBER", pattern: '0.0"%"' };
    case "text":
    default:
      return null;
  }
}

function makeGridRange(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  startColumnIndex: number,
  endColumnIndex: number
) {
  return {
    sheetId,
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex,
  };
}

function makeSingleColumnChartSource(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  columnIndex: number
) {
  return {
    sourceRange: {
      sources: [makeGridRange(sheetId, startRowIndex, endRowIndex, columnIndex, columnIndex + 1)],
    },
  };
}

export function buildSheetBatchUpdateRequests(params: {
  sheetId: number;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  columnFormats?: SheetNumberFormatKind[];
  includeChart: boolean;
  chart?: SheetChartSpec;
  subtitle?: string;
  extraSection?: SheetExtraSection;
}): { requests: Record<string, unknown>[]; chartCreated: boolean } {
  const { sheetId, headers, rows, columnFormats, includeChart, chart, subtitle, extraSection } =
    params;
  const trimmedSubtitle = subtitle?.trim() || undefined;
  const requests: Record<string, unknown>[] = [];
  const colCount = headers.length;
  const dataEndRow = rows.length + 1;

  // 1. Header row styling
  requests.push({
    repeatCell: {
      range: makeGridRange(sheetId, 0, 1, 0, colCount),
      cell: {
        userEnteredFormat: {
          backgroundColor: hexToRgbColor("#1e293b"),
          horizontalAlignment: "CENTER",
          verticalAlignment: "MIDDLE",
          textFormat: {
            foregroundColor: { red: 1, green: 1, blue: 1 },
            bold: true,
            fontSize: 10,
          },
        },
      },
      fields:
        "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)",
    },
  });

  // 2. Light borders on main table
  const borderColor = hexToRgbColor("#cbd5e1");
  const borderDef = {
    style: "SOLID",
    width: 1,
    color: borderColor,
  };
  requests.push({
    updateBorders: {
      range: makeGridRange(sheetId, 0, Math.max(1, dataEndRow), 0, colCount),
      top: borderDef,
      bottom: borderDef,
      left: borderDef,
      right: borderDef,
      innerHorizontal: borderDef,
      innerVertical: borderDef,
    },
  });

  // 3. Column number formatting for data rows
  if (rows.length > 0 && columnFormats && columnFormats.length > 0) {
    columnFormats.forEach((fmtKind, colIdx) => {
      if (colIdx >= colCount) return;
      const pattern = getNumberFormatPattern(fmtKind);
      if (!pattern) return;
      requests.push({
        repeatCell: {
          range: makeGridRange(sheetId, 1, dataEndRow, colIdx, colIdx + 1),
          cell: {
            userEnteredFormat: {
              numberFormat: pattern,
            },
          },
          fields: "userEnteredFormat.numberFormat",
        },
      });
    });
  }

  // 4. Extra section styling (2 blank rows after main table)
  if (extraSection && extraSection.headers.length > 0) {
    const extraTitleRowIdx = rows.length + 3;
    const extraHeaderRowIdx = rows.length + 4;
    const extraColCount = extraSection.headers.length;

    requests.push({
      repeatCell: {
        range: makeGridRange(sheetId, extraTitleRowIdx, extraTitleRowIdx + 1, 0, extraColCount),
        cell: {
          userEnteredFormat: {
            textFormat: { bold: true, fontSize: 11 },
          },
        },
        fields: "userEnteredFormat.textFormat",
      },
    });

    requests.push({
      repeatCell: {
        range: makeGridRange(sheetId, extraHeaderRowIdx, extraHeaderRowIdx + 1, 0, extraColCount),
        cell: {
          userEnteredFormat: {
            backgroundColor: hexToRgbColor("#e2e8f0"),
            textFormat: { bold: true, fontSize: 10 },
          },
        },
        fields: "userEnteredFormat(backgroundColor,textFormat)",
      },
    });
  }

  // 5. Auto-resize main columns
  requests.push({
    autoResizeDimensions: {
      dimensions: {
        sheetId,
        dimension: "COLUMNS",
        startIndex: 0,
        endIndex: colCount,
      },
    },
  });

  // 6. Native chart / heatmap formatting
  let chartCreated = false;
  if (includeChart && chart && chart.kind !== "NONE" && rows.length > 0) {
    const domainCol = chart.domainColumnIndex ?? 0;
    const anchorPosition = {
      overlayPosition: {
        anchorCell: {
          sheetId,
          rowIndex: 0,
          columnIndex: colCount + 1,
        },
        offsetXPixels: 16,
        offsetYPixels: 12,
        widthPixels: 760,
        heightPixels: chart.kind === "BAR" ? 560 : 440,
      },
    };

    if (chart.kind === "HEATMAP") {
      const startCol = chart.heatmapRange?.startCol ?? 1;
      const endCol = chart.heatmapRange?.endCol ?? Math.max(2, colCount - 1);
      const maxRgb = hexToRgbColor(chart.heatmapRange?.colorHex ?? "#2563eb");
      const midRgb = lightenRgbColor(maxRgb, 0.55);

      requests.push({
        addConditionalFormatRule: {
          rule: {
            ranges: [makeGridRange(sheetId, 1, dataEndRow, startCol, endCol)],
            gradientRule: {
              minpoint: {
                color: { red: 1, green: 1, blue: 1 },
                type: "MIN",
              },
              midpoint: {
                color: midRgb,
                type: "PERCENTILE",
                value: "50",
              },
              maxpoint: {
                color: maxRgb,
                type: "MAX",
              },
            },
          },
          index: 0,
        },
      });
      chartCreated = true;

      if (chart.series.length > 0) {
        const companionSeries = chart.series.map((s, idx) => ({
          series: makeSingleColumnChartSource(sheetId, 0, dataEndRow, s.columnIndex),
          targetAxis: "LEFT_AXIS",
          colorStyle: {
            rgbColor: hexToRgbColor(
              s.colorHex ?? DEFAULT_SERIES_PALETTE[idx % DEFAULT_SERIES_PALETTE.length]
            ),
          },
        }));

        requests.push({
          addChart: {
            chart: {
              spec: {
                title: chart.title,
                ...(trimmedSubtitle ? { subtitle: trimmedSubtitle } : {}),
                basicChart: {
                  chartType: "COLUMN",
                  legendPosition: "TOP_LEGEND",
                  headerCount: 1,
                  axis: [
                    { position: "BOTTOM_AXIS", title: chart.xAxisTitle ?? headers[domainCol] ?? "" },
                    { position: "LEFT_AXIS", title: chart.leftAxisTitle ?? "" },
                  ],
                  domains: [
                    {
                      domain: makeSingleColumnChartSource(sheetId, 0, dataEndRow, domainCol),
                    },
                  ],
                  series: companionSeries,
                },
              },
              position: anchorPosition,
            },
          },
        });
      }
    } else if (chart.kind === "PIE" || chart.kind === "DOUGHNUT") {
      const primarySeries = chart.series[0];
      if (primarySeries) {
        requests.push({
          addChart: {
            chart: {
              spec: {
                title: chart.title,
                ...(trimmedSubtitle ? { subtitle: trimmedSubtitle } : {}),
                pieChart: {
                  legendPosition: "RIGHT_LEGEND",
                  pieHole: chart.kind === "DOUGHNUT" ? 0.52 : 0,
                  domain: makeSingleColumnChartSource(sheetId, 0, dataEndRow, domainCol),
                  series: makeSingleColumnChartSource(
                    sheetId,
                    0,
                    dataEndRow,
                    primarySeries.columnIndex
                  ),
                },
              },
              position: anchorPosition,
            },
          },
        });
        chartCreated = true;
      }
    } else if (chart.series.length > 0) {
      const isHorizontalBar = chart.kind === "BAR";
      const hasRightAxis =
        !isHorizontalBar && chart.series.some((s) => s.targetAxis === "RIGHT_AXIS");

      const axis = isHorizontalBar
        ? [
            { position: "LEFT_AXIS", title: chart.xAxisTitle ?? headers[domainCol] ?? "" },
            { position: "BOTTOM_AXIS", title: chart.leftAxisTitle ?? "" },
          ]
        : [
            { position: "BOTTOM_AXIS", title: chart.xAxisTitle ?? headers[domainCol] ?? "" },
            { position: "LEFT_AXIS", title: chart.leftAxisTitle ?? "" },
            ...(hasRightAxis
              ? [{ position: "RIGHT_AXIS", title: chart.rightAxisTitle ?? "" }]
              : []),
          ];

      const seriesSpecs = chart.series.map((s, idx) => {
        const rgbColor = hexToRgbColor(
          s.colorHex ?? DEFAULT_SERIES_PALETTE[idx % DEFAULT_SERIES_PALETTE.length]
        );
        const seriesObj: Record<string, unknown> = {
          series: makeSingleColumnChartSource(sheetId, 0, dataEndRow, s.columnIndex),
          targetAxis: isHorizontalBar ? "BOTTOM_AXIS" : s.targetAxis ?? "LEFT_AXIS",
          colorStyle: { rgbColor },
        };

        if (chart.kind === "COMBO") {
          const comboType = s.seriesType ?? "COLUMN";
          seriesObj.type = comboType;
          if (comboType === "LINE") {
            seriesObj.lineStyle = {
              width: 2,
              type: s.dashed ? "MEDIUM_DASHED" : "SOLID",
            };
          }
        } else if (chart.kind === "LINE") {
          seriesObj.lineStyle = {
            width: 2,
            type: s.dashed ? "MEDIUM_DASHED" : "SOLID",
          };
        }

        return seriesObj;
      });

      const basicChart: Record<string, unknown> = {
        chartType: chart.kind,
        legendPosition: "TOP_LEGEND",
        headerCount: 1,
        axis,
        domains: [
          {
            domain: makeSingleColumnChartSource(sheetId, 0, dataEndRow, domainCol),
          },
        ],
        series: seriesSpecs,
      };

      if (chart.kind !== "LINE" && chart.stackedType) {
        basicChart.stackedType = chart.stackedType;
      }

      requests.push({
        addChart: {
          chart: {
            spec: {
              title: chart.title,
              ...(trimmedSubtitle ? { subtitle: trimmedSubtitle } : {}),
              basicChart,
            },
            position: anchorPosition,
          },
        },
      });
      chartCreated = true;
    }
  }

  return { requests, chartCreated };
}

function headersToRecord(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

/**
 * Extracts a user Google OAuth 2.0 access token from an incoming HTTP Authorization header.
 * Ignores OIDC ID tokens (such as Cloud Run IAM tokens) so IAM-only deployments fall back to ADC.
 */
export function extractUserOAuthAccessToken(
  authHeader?: string | string[]
): string | undefined {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw || typeof raw !== "string") {
    return undefined;
  }

  const match = raw.trim().match(/^Bearer\s+(\S+)$/i);
  if (!match?.[1]) {
    return undefined;
  }

  const token = match[1].trim();
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    try {
      const payloadSegment = token.split(".")[1];
      const decoded = JSON.parse(
        Buffer.from(payloadSegment, "base64url").toString("utf-8")
      ) as { iss?: string; aud?: string | string[] };
      const iss = typeof decoded.iss === "string" ? decoded.iss : "";
      const aud = typeof decoded.aud === "string" ? decoded.aud : "";
      if (iss.includes("accounts.google.com") || aud.endsWith(".run.app")) {
        return undefined;
      }
    } catch {
      // Not a decodable JSON JWT payload; pass through as-is
    }
  }

  return token;
}

let cachedAdcAuth: GoogleAuth | null = null;
let cachedOAuthClient: { key: string; client: OAuth2Client } | null = null;

async function resolveGoogleAuthHeaders(
  userAccessToken?: string
): Promise<Record<string, string>> {
  if (userAccessToken) {
    return { authorization: `Bearer ${userAccessToken}` };
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim();

  if (clientId && clientSecret && refreshToken) {
    const cacheKey = `${clientId}:${clientSecret}:${refreshToken}`;
    if (!cachedOAuthClient || cachedOAuthClient.key !== cacheKey) {
      const client = new OAuth2Client(clientId, clientSecret);
      client.setCredentials({ refresh_token: refreshToken });
      cachedOAuthClient = { key: cacheKey, client };
    }
    const reqHeaders = await cachedOAuthClient.client.getRequestHeaders();
    const record = headersToRecord(reqHeaders);
    if (!record.authorization && !record.Authorization) {
      throw new Error("Google OAuth2 액세스 토큰을 발급받지 못했습니다.");
    }
    return record;
  }

  if (!cachedAdcAuth) {
    cachedAdcAuth = new GoogleAuth({
      scopes: [
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/drive.file",
      ],
    });
  }
  const client = await cachedAdcAuth.getClient();
  const reqHeaders = await client.getRequestHeaders();
  const record = headersToRecord(reqHeaders);
  if (!record.authorization && !record.Authorization) {
    throw new Error(
      "Google 인증 토큰을 가져오지 못했습니다. 로컬에서는 `gcloud auth application-default login`을 실행해 주세요."
    );
  }
  return record;
}

function translateGoogleApiError(
  status: number,
  rawBody: string,
  hasTargetSpreadsheet: boolean,
  usedUserOAuth: boolean
): string {
  const lower = rawBody.toLowerCase();

  if (lower.includes("service_disabled") || lower.includes("has not been used in project")) {
    return "Google Sheets API가 프로젝트에서 비활성화되어 있습니다. `gcloud services enable sheets.googleapis.com` 명령으로 API를 활성화해 주세요.";
  }

  if (usedUserOAuth && status === 401) {
    return "사용자 Google OAuth 인증 토큰이 만료되었거나 유효하지 않습니다. Gemini Enterprise에서 Google 계정을 다시 연결(재인증)해 주세요.";
  }

  if (
    lower.includes("quota project") ||
    lower.includes("user_project_denied") ||
    lower.includes("requires a quota project")
  ) {
    return "Google Sheets API 호출을 위한 할당량 프로젝트(Quota Project)가 설정되지 않았거나 권한이 없습니다. `gcloud auth application-default set-quota-project <프로젝트ID>`를 실행해 주세요.";
  }

  if (
    lower.includes("access_token_scope_insufficient") ||
    lower.includes("insufficient authentication scopes")
  ) {
    if (usedUserOAuth) {
      return "전달된 사용자 OAuth 토큰에 Sheets/Drive 권한(scope)이 부족합니다. Gemini Enterprise Custom MCP Server의 OAuth 2.0 설정에 `https://www.googleapis.com/auth/spreadsheets`와 `https://www.googleapis.com/auth/drive.file` 스코프를 추가해 주세요.";
    }
    return "Google 인증 토큰에 Sheets/Drive 권한(scope)이 부족합니다. 로컬에서는 서비스 계정 가장(`gcloud auth application-default login --impersonate-service-account=<서비스계정>`) 또는 직접 발급한 OAuth 클라이언트(`--client-id-file`)로 로그인해 주세요.";
  }

  if (lower.includes("storagequotaexceeded") || lower.includes("quota exceeded")) {
    return "서비스 계정(Cloud Run 등)의 내 드라이브 저장 용량 제한(0GB)으로 새 스프레드시트를 생성할 수 없습니다. 본인의 Google Sheets를 미리 만든 뒤 서비스 계정에 '편집자' 권한으로 공유하고, 시트 URL(또는 ID)을 입력하거나 `GOOGLE_SPREADSHEET_ID` 환경변수를 설정해 주세요.";
  }

  if (hasTargetSpreadsheet && (status === 403 || status === 404)) {
    return "지정한 Google Sheets에 접근할 수 없습니다. 시트 ID가 올바른지 확인하고, 서비스 계정(또는 로그인 계정)에 '편집자(Editor)' 권한으로 공유되어 있는지 확인해 주세요.";
  }

  if (!usedUserOAuth && !hasTargetSpreadsheet && status === 403 && lower.includes("permission")) {
    return "사용자 OAuth 토큰이 전달되지 않아 서버 서비스 계정으로는 개인 드라이브에 새 스프레드시트를 생성할 수 없습니다. Gemini Enterprise OAuth 2.0 연동을 완료하거나, 본인 드라이브의 빈 시트를 서비스 계정에 '편집자'로 공유한 뒤 시트 URL(또는 `GOOGLE_SPREADSHEET_ID`)을 지정해 주세요.";
  }

  let parsedMsg = rawBody;
  try {
    const json = JSON.parse(rawBody) as { error?: { message?: string } };
    if (json.error?.message) {
      parsedMsg = json.error.message;
    }
  } catch {
    // keep rawBody
  }

  return `Google Sheets API 오류 (HTTP ${status}): ${parsedMsg}`;
}

async function googleApiJson<T>(
  url: string,
  authHeaders: Record<string, string>,
  init: RequestInit,
  hasTargetSpreadsheet: boolean,
  usedUserOAuth: boolean
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      translateGoogleApiError(response.status, text, hasTargetSpreadsheet, usedUserOAuth)
    );
  }

  return text ? (JSON.parse(text) as T) : ({} as T);
}

export function getExportConfig(hasUserOAuthToken = false): ExportConfigPayload {
  if (hasUserOAuthToken) {
    return {
      kind: "export_config",
      hasDefaultSpreadsheet: false,
      defaultSpreadsheetHint: null,
      authMode: "user_oauth",
    };
  }

  const hasOAuthEnv = Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim()
  );
  const authMode = hasOAuthEnv ? "oauth_env" : "adc";

  const raw = process.env.GOOGLE_SPREADSHEET_ID?.trim();
  if (!raw) {
    return {
      kind: "export_config",
      hasDefaultSpreadsheet: false,
      defaultSpreadsheetHint: null,
      authMode,
    };
  }

  try {
    const parsed = parseSpreadsheetId(raw);
    if (!parsed) {
      return {
        kind: "export_config",
        hasDefaultSpreadsheet: false,
        defaultSpreadsheetHint: null,
        authMode,
      };
    }
    const hint =
      parsed.length > 10 ? `${parsed.slice(0, 6)}...${parsed.slice(-4)}` : parsed;
    return {
      kind: "export_config",
      hasDefaultSpreadsheet: true,
      defaultSpreadsheetHint: hint,
      authMode,
    };
  } catch {
    return {
      kind: "export_config",
      hasDefaultSpreadsheet: false,
      defaultSpreadsheetHint: null,
      authMode,
    };
  }
}

export function isUserOAuthRequired(): boolean {
  return process.env.REQUIRE_USER_OAUTH?.trim().toLowerCase() === "true";
}

export async function exportToGoogleSheet(
  input: ExportToGoogleSheetInput,
  options?: { userAccessToken?: string }
): Promise<SheetExportResult> {
  const includeChart = input.includeChart ?? true;
  const userAccessToken = options?.userAccessToken;
  const usedUserOAuth = Boolean(userAccessToken);

  if (isUserOAuthRequired() && !usedUserOAuth) {
    throw new Error(
      "이 서버는 사용자 OAuth 2.0 인증이 필수로 설정되어 있습니다(REQUIRE_USER_OAUTH=true). Gemini Enterprise에서 Google 계정 연동을 완료한 뒤 다시 시도해 주세요."
    );
  }
  const targetSpreadsheetId =
    parseSpreadsheetId(input.spreadsheetId) ??
    (usedUserOAuth ? null : parseSpreadsheetId(process.env.GOOGLE_SPREADSHEET_ID));

  const authHeaders = await resolveGoogleAuthHeaders(userAccessToken);

  const mainColCount = input.headers.length;
  const extraColCount = input.extraSection?.headers.length ?? 0;
  const maxCols = Math.max(mainColCount, extraColCount, 1);
  const totalDataRows =
    1 + input.rows.length + (input.extraSection ? 4 + input.extraSection.rows.length : 0);
  const gridRows = Math.max(totalDataRows + 40, 100);
  const gridCols = Math.max(mainColCount + 14, 26);

  let spreadsheetId: string;
  let sheetId: number;
  let sheetTitle: string;
  let mode: "appended_tab" | "created_spreadsheet";

  if (targetSpreadsheetId) {
    mode = "appended_tab";
    spreadsheetId = targetSpreadsheetId;
    sheetTitle = sanitizeSheetTitle(input.sheetName || input.title, true);

    const addSheetRes = await googleApiJson<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      authHeaders,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: sheetTitle,
                  gridProperties: {
                    rowCount: gridRows,
                    columnCount: gridCols,
                    frozenRowCount: 1,
                  },
                },
              },
            },
          ],
        }),
      },
      true,
      usedUserOAuth
    );

    const addedProps = addSheetRes.replies?.[0]?.addSheet?.properties;
    sheetId = addedProps?.sheetId ?? 0;
    sheetTitle = addedProps?.title ?? sheetTitle;
  } else {
    mode = "created_spreadsheet";
    sheetTitle = sanitizeSheetTitle(input.sheetName || input.title, false);

    const createRes = await googleApiJson<{
      spreadsheetId: string;
      sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
    }>(
      SHEETS_API_BASE,
      authHeaders,
      {
        method: "POST",
        body: JSON.stringify({
          properties: {
            title: input.title,
            locale: "ko_KR",
            timeZone: "Asia/Seoul",
          },
          sheets: [
            {
              properties: {
                title: sheetTitle,
                gridProperties: {
                  rowCount: gridRows,
                  columnCount: gridCols,
                  frozenRowCount: 1,
                },
              },
            },
          ],
        }),
      },
      false,
      usedUserOAuth
    );

    spreadsheetId = createRes.spreadsheetId;
    const firstProps = createRes.sheets?.[0]?.properties;
    sheetId = firstProps?.sheetId ?? 0;
    sheetTitle = firstProps?.title ?? sheetTitle;

    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
    if (folderId) {
      try {
        await googleApiJson(
          `${DRIVE_API_BASE}/${encodeURIComponent(spreadsheetId)}?addParents=${encodeURIComponent(folderId)}&supportsAllDrives=true`,
          authHeaders,
          { method: "PATCH", body: JSON.stringify({}) },
          false,
          usedUserOAuth
        );
      } catch (err) {
        console.warn("Warning: Failed to move new spreadsheet to folder:", err);
      }
    }

    const shareEmail = process.env.GOOGLE_SHARE_EMAIL?.trim();
    if (shareEmail) {
      try {
        await googleApiJson(
          `${DRIVE_API_BASE}/${encodeURIComponent(spreadsheetId)}/permissions?supportsAllDrives=true`,
          authHeaders,
          {
            method: "POST",
            body: JSON.stringify({
              type: "user",
              role: "writer",
              emailAddress: shareEmail,
            }),
          },
          false,
          usedUserOAuth
        );
      } catch (err) {
        console.warn("Warning: Failed to share new spreadsheet:", err);
      }
    }
  }

  const normalizeRow = (row: Array<string | number | null>) =>
    row.map((cell) => (cell === null || cell === undefined ? "" : cell));

  const values: Array<Array<string | number>> = [
    input.headers,
    ...input.rows.map(normalizeRow),
  ];

  if (input.extraSection) {
    values.push([], [], [input.extraSection.title], input.extraSection.headers);
    for (const extraRow of input.extraSection.rows) {
      values.push(normalizeRow(extraRow));
    }
  }

  const escapedTitle = sheetTitle.replace(/'/g, "''");
  const endColLetter = columnNumberToLetter(maxCols);
  const a1Range = `'${escapedTitle}'!A1:${endColLetter}${values.length}`;

  await googleApiJson(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1Range)}?valueInputOption=RAW`,
    authHeaders,
    {
      method: "PUT",
      body: JSON.stringify({
        range: a1Range,
        majorDimension: "ROWS",
        values,
      }),
    },
    Boolean(targetSpreadsheetId),
    usedUserOAuth
  );

  const { requests, chartCreated } = buildSheetBatchUpdateRequests({
    sheetId,
    headers: input.headers,
    rows: input.rows,
    columnFormats: input.columnFormats,
    includeChart,
    chart: input.chart,
    subtitle: input.subtitle,
    extraSection: input.extraSection,
  });

  if (requests.length > 0) {
    await googleApiJson(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      authHeaders,
      {
        method: "POST",
        body: JSON.stringify({ requests }),
      },
      Boolean(targetSpreadsheetId),
      usedUserOAuth
    );
  }

  const chartKind: SheetChartKind = chartCreated ? input.chart?.kind ?? "NONE" : "NONE";

  return {
    kind: "sheet_export_result",
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${sheetId}`,
    sheetId,
    sheetTitle,
    rowCount: input.rows.length,
    columnCount: mainColCount,
    chartCreated,
    chartKind,
    mode,
  };
}
