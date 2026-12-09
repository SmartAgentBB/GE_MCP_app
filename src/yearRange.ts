import type { BigQuery } from "@google-cloud/bigquery";
import {
  buildEraPresets,
  buildYearsArray,
  DEFAULT_DATA_RANGE,
  type DataYearRange,
} from "./types.js";

const DEFAULT_METADATA_CHECK_TTL_MS = 10_000;
const DEFAULT_VIEW_REFRESH_TTL_MS = 60_000;
const SAFETY_FULL_REFRESH_MS = 10 * 60 * 1000;
const OUT_OF_RANGE_RECHECK_COOLDOWN_MS = 5_000;
const VALID_YEAR_MIN = 1900;
const VALID_YEAR_MAX = 2100;

interface YearRangeCacheEntry {
  range: DataYearRange;
  versionKey: string | null;
  checkedAt: number;
  queriedAt: number;
}

const yearRangeCache = new Map<string, YearRangeCacheEntry>();
const inFlightRefreshes = new Map<string, Promise<DataYearRange>>();

function readTtlMs(envName: string, fallback: number): number {
  const raw = process.env[envName]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function toFiniteYear(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  if (typeof value === "bigint") {
    return Number(value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }
  return null;
}

function toDateStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "object" && "value" in value) {
    const inner = (value as { value?: unknown }).value;
    return inner === null || inner === undefined ? null : String(inner).slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function logYearRangeChange(tableId: string, prev: DataYearRange | null, next: DataYearRange): void {
  const msg = JSON.stringify({
    type: "year_range_detected",
    timestamp: new Date().toISOString(),
    tableId,
    previous: prev ? `${prev.minYear}~${prev.maxYear} (${prev.latestDate ?? "unknown"})` : null,
    current: `${next.minYear}~${next.maxYear} (${next.latestDate ?? "unknown"})`,
  });
  if (process.argv.includes("--stdio")) {
    console.error(msg);
  } else {
    console.info(msg);
  }
}

export function clearYearRangeCache(tableId?: string): void {
  if (tableId) {
    yearRangeCache.delete(tableId);
    inFlightRefreshes.delete(tableId);
    return;
  }
  yearRangeCache.clear();
  inFlightRefreshes.clear();
}

export function getCachedYearRange(tableId: string): DataYearRange | null {
  return yearRangeCache.get(tableId)?.range ?? null;
}

export function clampYear(
  value: number,
  fallback: number,
  dataRange: DataYearRange = DEFAULT_DATA_RANGE
): number {
  const safeFallback = Number.isFinite(fallback)
    ? Math.max(dataRange.minYear, Math.min(dataRange.maxYear, Math.trunc(fallback)))
    : dataRange.maxYear;
  if (!Number.isFinite(value)) return safeFallback;
  return Math.max(dataRange.minYear, Math.min(dataRange.maxYear, Math.trunc(value)));
}

export function extractRequestedYearsFromScope(rawScope?: string): number[] {
  if (!rawScope) return [];
  const trimmed = rawScope.trim();
  const rangeMatch = trimmed.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (rangeMatch) {
    return [Number(rangeMatch[1]), Number(rangeMatch[2])].filter(
      (y) => y >= VALID_YEAR_MIN && y <= VALID_YEAR_MAX
    );
  }
  const single = Number(trimmed);
  if (Number.isInteger(single) && single >= VALID_YEAR_MIN && single <= VALID_YEAR_MAX) {
    return [single];
  }
  return [];
}

export function resolveScopeDateRange(
  rawScope?: string,
  dataRange: DataYearRange = DEFAULT_DATA_RANGE
): {
  scope: string;
  startYear: number;
  endYear: number;
  label: string;
} {
  const defaultYear = dataRange.maxYear;
  const normalized = (rawScope ?? String(defaultYear)).trim().toUpperCase();
  const presets = buildEraPresets(dataRange.minYear, dataRange.maxYear);
  const preset = presets.find((p) => p.id === normalized);
  if (preset) {
    return {
      scope: preset.id,
      startYear: preset.startYear,
      endYear: preset.endYear,
      label: preset.label,
    };
  }

  const rangeMatch = normalized.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (rangeMatch) {
    const y1 = Number(rangeMatch[1]);
    const y2 = Number(rangeMatch[2]);
    if (
      y1 >= dataRange.minYear &&
      y1 <= dataRange.maxYear &&
      y2 >= dataRange.minYear &&
      y2 <= dataRange.maxYear
    ) {
      const startYear = Math.min(y1, y2);
      const endYear = Math.max(y1, y2);
      return {
        scope: startYear === endYear ? String(startYear) : `${startYear}-${endYear}`,
        startYear,
        endYear,
        label: startYear === endYear ? `${startYear}년` : `${startYear}~${endYear}년`,
      };
    }
  }

  const parsed = Number(normalized);
  if (Number.isInteger(parsed) && parsed >= dataRange.minYear && parsed <= dataRange.maxYear) {
    return {
      scope: String(parsed),
      startYear: parsed,
      endYear: parsed,
      label: `${parsed}년`,
    };
  }

  return {
    scope: String(defaultYear),
    startYear: defaultYear,
    endYear: defaultYear,
    label: `${defaultYear}년`,
  };
}

async function readTableVersionKey(bigquery: BigQuery, tableId: string): Promise<string | null> {
  const parts = tableId.split(".");
  if (parts.length !== 3) return null;
  const [projectId, datasetId, tableName] = parts;

  try {
    const [metadata] = await bigquery
      .dataset(datasetId, { projectId })
      .table(tableName)
      .getMetadata();

    const tableType = String((metadata as { type?: unknown })?.type ?? "").toUpperCase();
    if (tableType && tableType !== "TABLE") {
      return null;
    }

    const metaObj = metadata as {
      lastModifiedTime?: unknown;
      numRows?: unknown;
      streamingBuffer?: { estimatedRows?: unknown; newestEntryTime?: unknown };
    };
    const lastModifiedTime =
      metaObj.lastModifiedTime !== undefined && metaObj.lastModifiedTime !== null
        ? String(metaObj.lastModifiedTime)
        : "";
    const numRows =
      metaObj.numRows !== undefined && metaObj.numRows !== null ? String(metaObj.numRows) : "";
    const sbRows =
      metaObj.streamingBuffer?.estimatedRows !== undefined &&
      metaObj.streamingBuffer?.estimatedRows !== null
        ? String(metaObj.streamingBuffer.estimatedRows)
        : "";
    const sbTime =
      metaObj.streamingBuffer?.newestEntryTime !== undefined &&
      metaObj.streamingBuffer?.newestEntryTime !== null
        ? String(metaObj.streamingBuffer.newestEntryTime)
        : "";

    if (!lastModifiedTime && !numRows && !sbRows) {
      return null;
    }
    return `${lastModifiedTime}|${numRows}|${sbRows}|${sbTime}`;
  } catch {
    return null;
  }
}

async function queryTableYearRange(
  bigquery: BigQuery,
  tableId: string,
  maxBytesBilled: string
): Promise<DataYearRange> {
  const sql = `
    SELECT
      MIN(EXTRACT(YEAR FROM \`날짜\`)) AS min_year,
      MAX(EXTRACT(YEAR FROM \`날짜\`)) AS max_year,
      FORMAT_DATE('%Y-%m-%d', MAX(\`날짜\`)) AS latest_date
    FROM \`${tableId}\`
    WHERE \`날짜\` IS NOT NULL
  `;

  const [rawRows] = await bigquery.query({
    query: sql,
    maximumBytesBilled: maxBytesBilled,
  });

  const row = (rawRows as Record<string, unknown>[])[0];
  const minYear = toFiniteYear(row?.min_year);
  const maxYear = toFiniteYear(row?.max_year);
  const latestDate = toDateStringOrNull(row?.latest_date);

  if (
    minYear === null ||
    maxYear === null ||
    minYear < VALID_YEAR_MIN ||
    maxYear > VALID_YEAR_MAX ||
    minYear > maxYear
  ) {
    return DEFAULT_DATA_RANGE;
  }

  return {
    minYear,
    maxYear,
    latestDate,
    years: buildYearsArray(minYear, maxYear),
  };
}

/**
 * Resolves the available year range in the BigQuery boxoffice table.
 * Uses BigQuery table metadata (lastModifiedTime / numRows, zero bytes billed)
 * to detect table additions/updates and re-queries MIN/MAX year only when needed.
 */
export async function resolveTableYearRange(
  bigquery: BigQuery,
  tableId: string,
  options?: {
    forceRefresh?: boolean;
    requestedYears?: number[];
    maxBytesBilled?: string;
  }
): Promise<DataYearRange> {
  const now = Date.now();
  const metadataCheckTtlMs = readTtlMs("YEAR_RANGE_CHECK_TTL_MS", DEFAULT_METADATA_CHECK_TTL_MS);
  const viewRefreshTtlMs = readTtlMs("YEAR_RANGE_VIEW_TTL_MS", DEFAULT_VIEW_REFRESH_TTL_MS);
  const maxBytesBilled = options?.maxBytesBilled ?? "3000000000";

  const cached = yearRangeCache.get(tableId);
  const requestedYears = (options?.requestedYears ?? []).filter((y) => Number.isFinite(y));
  const hasOutOfRangeRequest = Boolean(
    cached &&
      requestedYears.some((y) => y < cached.range.minYear || y > cached.range.maxYear)
  );

  if (
    cached &&
    !options?.forceRefresh &&
    !hasOutOfRangeRequest &&
    now - cached.checkedAt < metadataCheckTtlMs
  ) {
    return cached.range;
  }

  const existingInFlight = inFlightRefreshes.get(tableId);
  if (existingInFlight && !options?.forceRefresh && !hasOutOfRangeRequest) {
    return existingInFlight;
  }

  const refreshPromise = (async (): Promise<DataYearRange> => {
    const checkTime = Date.now();
    const versionKey = await readTableVersionKey(bigquery, tableId);
    const latestCached = yearRangeCache.get(tableId);

    const needsSqlQuery =
      !latestCached ||
      Boolean(options?.forceRefresh) ||
      (versionKey !== null && versionKey !== latestCached.versionKey) ||
      (hasOutOfRangeRequest &&
        (versionKey === null ||
          versionKey !== latestCached.versionKey ||
          checkTime - latestCached.queriedAt >= OUT_OF_RANGE_RECHECK_COOLDOWN_MS)) ||
      (versionKey === null && checkTime - latestCached.queriedAt >= viewRefreshTtlMs) ||
      checkTime - latestCached.queriedAt >= SAFETY_FULL_REFRESH_MS;

    if (!needsSqlQuery && latestCached) {
      latestCached.checkedAt = checkTime;
      return latestCached.range;
    }

    const nextRange = await queryTableYearRange(bigquery, tableId, maxBytesBilled);
    const prevRange = latestCached?.range ?? null;
    if (
      prevRange &&
      (prevRange.minYear !== nextRange.minYear ||
        prevRange.maxYear !== nextRange.maxYear ||
        prevRange.latestDate !== nextRange.latestDate)
    ) {
      logYearRangeChange(tableId, prevRange, nextRange);
    }

    const finishedAt = Date.now();
    yearRangeCache.set(tableId, {
      range: nextRange,
      versionKey,
      checkedAt: finishedAt,
      queriedAt: finishedAt,
    });
    return nextRange;
  })();

  inFlightRefreshes.set(tableId, refreshPromise);
  try {
    return await refreshPromise;
  } finally {
    if (inFlightRefreshes.get(tableId) === refreshPromise) {
      inFlightRefreshes.delete(tableId);
    }
  }
}
