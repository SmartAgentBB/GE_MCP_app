export const MIN_YEAR = 2010;
export const MAX_YEAR = 2025;
export const ALL_YEARS: number[] = Array.from(
  { length: MAX_YEAR - MIN_YEAR + 1 },
  (_, idx) => MIN_YEAR + idx
);

export type EraPresetId = "ALL" | "GOLDEN" | "PANDEMIC" | "ENDEMIC" | "RECENT5";

export interface EraPresetMeta {
  id: EraPresetId;
  label: string;
  shortLabel: string;
  startYear: number;
  endYear: number;
}

export const ERA_PRESETS: EraPresetMeta[] = [
  { id: "ALL", label: "전체 (2010~2025)", shortLabel: "전체 10~25", startYear: 2010, endYear: 2025 },
  { id: "GOLDEN", label: "황금기 (2013~2019)", shortLabel: "황금기 13~19", startYear: 2013, endYear: 2019 },
  { id: "PANDEMIC", label: "팬데믹 (2020~2022)", shortLabel: "팬데믹 20~22", startYear: 2020, endYear: 2022 },
  { id: "ENDEMIC", label: "엔데믹 (2023~2025)", shortLabel: "엔데믹 23~25", startYear: 2023, endYear: 2025 },
  { id: "RECENT5", label: "최근 5년 (2021~2025)", shortLabel: "최근 5년", startYear: 2021, endYear: 2025 },
];

export type YearScopeOption = string;
export type MonthlyMetricOption = "audience" | "sales" | "movie_count" | "atp";
export type MonthlyDisplayMode = "timeline" | "yoy" | "origin" | "heatmap";
export type TopMetricOption = "audience" | "sales";
export type CountryFilterOption = "ALL" | "KOREAN" | "FOREIGN";
export type AlignModeOption = "calendar" | "release_week";
export type ShareGroupByOption = "distributor" | "genre" | "country" | "rating";
export type ShareViewMode = "snapshot" | "trend";

export interface YearlyOverviewRow {
  year: number;
  total_audience: number;
  total_sales: number;
  total_screenings: number;
  movie_count: number;
  avg_ticket_price: number;
  korean_audience: number;
  korean_sales: number;
  us_audience: number;
  jp_audience: number;
  other_audience: number;
  tier_10m_count: number;
  tier_10m_aud: number;
  tier_5m_count: number;
  tier_5m_aud: number;
  tier_mid_count: number;
  tier_mid_aud: number;
  tier_small_count: number;
  tier_small_aud: number;
  top10_audience: number;
  top10_share: number;
}

export interface YearlyOverviewPayload {
  view: "yearly";
  startYear: number;
  endYear: number;
  benchmarkYear: number;
  rows: YearlyOverviewRow[];
  benchmarkRow: YearlyOverviewRow | null;
  [key: string]: unknown;
}

export interface MonthlyBoxofficeRow {
  year: number;
  month: number;
  total_audience: number;
  total_sales: number;
  movie_count: number;
  avg_ticket_price: number;
  korean_audience: number;
  foreign_audience: number;
  korean_sales: number;
  foreign_sales: number;
  korean_movie_count: number;
  foreign_movie_count: number;
}

export interface MonthlyCompareRow {
  month: number;
  label: string;
  total_audience: number;
  total_sales: number;
  movie_count: number;
  avg_ticket_price: number;
}

export interface MonthlyBoxofficePayload {
  view: "monthly";
  startYear: number;
  endYear: number;
  compareTarget: string;
  metric: MonthlyMetricOption;
  displayMode?: MonthlyDisplayMode;
  rows: MonthlyBoxofficeRow[];
  compareRows?: MonthlyCompareRow[];
  [key: string]: unknown;
}

export interface TopMovieRow {
  movie_name: string;
  display_name: string;
  release_date: string | null;
  distributor: string | null;
  country: string | null;
  genre: string | null;
  year_audience: number;
  year_sales: number;
  cumulative_audience: number;
  max_screens: number;
  total_screenings: number;
  audience_per_screening: number;
  audience_share: number;
  screening_share: number;
}

export interface TopMoviesPayload {
  view: "top20";
  scope: YearScopeOption;
  scopeLabel: string;
  metric: TopMetricOption;
  countryFilter: CountryFilterOption;
  marketAudience: number;
  marketSales: number;
  top10Share: number;
  over1mCount: number;
  over10mCount: number;
  rows: TopMovieRow[];
  [key: string]: unknown;
}

export interface WeeklyTrendRow {
  movie_name: string;
  week_key: string;
  weekly_audience: number;
  weekly_sales: number;
  weekly_screenings: number;
  max_screens: number;
  cumulative_audience: number;
  run_cumulative_audience: number;
}

export interface MovieRunSummary {
  movie_name: string;
  release_date: string | null;
  country: string | null;
  distributor: string | null;
  total_audience: number;
  max_screens: number;
  week1_audience: number;
  week2_audience: number;
  drop_rate_w2: number | null;
  peak_week: string;
  is_reverse_run: boolean;
}

export interface WeeklyMovieTrendPayload {
  view: "weekly";
  movies: string[];
  alignMode: AlignModeOption;
  rows: WeeklyTrendRow[];
  summaries: MovieRunSummary[];
  [key: string]: unknown;
}

export interface MovieSearchCandidate {
  movie_name: string;
  query_token: string;
  release_date: string | null;
  release_year: number | null;
  total_audience: number;
  country: string | null;
  distributor: string | null;
}

export interface MovieSearchPayload {
  kind: "search_result";
  query: string;
  candidates: MovieSearchCandidate[];
  [key: string]: unknown;
}

export interface DistributorShareRow {
  name: string;
  movie_count: number;
  total_audience: number;
  total_sales: number;
  total_screenings: number;
  audience_share: number;
  sales_share: number;
  screening_share: number;
  efficiency_gap: number;
  avg_ticket_price: number;
}

export interface DistributorTrendRow {
  year: number;
  shares: Record<string, number>;
  audiences: Record<string, number>;
}

export interface DistributorSharePayload {
  view: "share";
  mode: ShareViewMode;
  scope: YearScopeOption;
  scopeLabel: string;
  startYear: number;
  endYear: number;
  groupBy: ShareGroupByOption;
  totalAudience: number;
  totalSales: number;
  totalScreenings: number;
  rows: DistributorShareRow[];
  trendSeries?: string[];
  trendRows?: DistributorTrendRow[];
  [key: string]: unknown;
}

export type CustomChartType =
  | "bar"
  | "horizontalBar"
  | "line"
  | "combo"
  | "doughnut"
  | "table";

export interface CustomSeriesSpec {
  key: string;
  label: string;
  type?: "bar" | "line";
  yAxisId?: "y" | "y1";
}

export interface CustomAnalysisPayload {
  view: "custom";
  title: string;
  description?: string;
  sql: string;
  chartType: CustomChartType;
  xKey: string;
  series: CustomSeriesSpec[];
  rows: Record<string, string | number | null>[];
  [key: string]: unknown;
}

export type BoxofficePayload =
  | YearlyOverviewPayload
  | MonthlyBoxofficePayload
  | TopMoviesPayload
  | WeeklyMovieTrendPayload
  | DistributorSharePayload
  | CustomAnalysisPayload;

export type SheetChartKind =
  | "COLUMN"
  | "BAR"
  | "LINE"
  | "COMBO"
  | "PIE"
  | "DOUGHNUT"
  | "HEATMAP"
  | "NONE";

export type SheetStackedType = "NOT_STACKED" | "STACKED" | "PERCENT_STACKED";

export type SheetNumberFormatKind =
  | "text"
  | "integer"
  | "decimal"
  | "currency"
  | "percent_point";

export interface SheetChartSeriesSpec {
  columnIndex: number;
  label: string;
  seriesType?: "COLUMN" | "LINE" | "AREA";
  targetAxis?: "LEFT_AXIS" | "RIGHT_AXIS";
  colorHex?: string;
  dashed?: boolean;
}

export interface SheetChartSpec {
  kind: SheetChartKind;
  title: string;
  stackedType?: SheetStackedType;
  domainColumnIndex?: number;
  xAxisTitle?: string;
  leftAxisTitle?: string;
  rightAxisTitle?: string;
  series: SheetChartSeriesSpec[];
  heatmapRange?: {
    startCol: number;
    endCol: number;
    colorHex?: string;
  };
}

export interface SheetExtraSection {
  title: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
}

export interface SheetExportSpec {
  title: string;
  sheetName?: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  columnFormats?: SheetNumberFormatKind[];
  chart?: SheetChartSpec;
  extraSection?: SheetExtraSection;
}

export interface SheetExportResult {
  kind: "sheet_export_result";
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetId: number;
  sheetTitle: string;
  rowCount: number;
  columnCount: number;
  chartCreated: boolean;
  chartKind: SheetChartKind;
  mode: "appended_tab" | "created_spreadsheet";
  [key: string]: unknown;
}

export interface ExportConfigPayload {
  kind: "export_config";
  hasDefaultSpreadsheet: boolean;
  defaultSpreadsheetHint: string | null;
  authMode: "user_oauth" | "oauth_env" | "adc";
  [key: string]: unknown;
}
