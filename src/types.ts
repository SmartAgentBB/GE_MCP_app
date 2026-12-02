export type YearOption = "2024" | "2025";
export type MonthlyYearOption = YearOption | "ALL";
export type MonthlyMetricOption = "audience" | "sales" | "movie_count";
export type TopMetricOption = "audience" | "sales";
export type AlignModeOption = "calendar" | "release_week";
export type ShareGroupByOption = "distributor" | "genre";

export interface MonthlyBoxofficeRow {
  year: number;
  month: number;
  total_audience: number;
  total_sales: number;
  movie_count: number;
  korean_audience: number;
  foreign_audience: number;
  korean_sales: number;
  foreign_sales: number;
  korean_movie_count: number;
  foreign_movie_count: number;
}

export interface MonthlyBoxofficePayload {
  view: "monthly";
  year: MonthlyYearOption;
  metric?: MonthlyMetricOption;
  rows: MonthlyBoxofficeRow[];
  [key: string]: unknown;
}

export interface TopMovieRow {
  movie_name: string;
  release_date: string | null;
  distributor: string | null;
  country: string | null;
  genre: string | null;
  year_audience: number;
  year_sales: number;
  cumulative_audience: number;
}

export interface TopMoviesPayload {
  view: "top20";
  year: YearOption;
  metric: TopMetricOption;
  rows: TopMovieRow[];
  [key: string]: unknown;
}

export interface WeeklyTrendRow {
  movie_name: string;
  week_key: string;
  weekly_audience: number;
  weekly_sales: number;
  cumulative_audience: number;
}

export interface WeeklyMovieTrendPayload {
  view: "weekly";
  movies: string[];
  alignMode: AlignModeOption;
  rows: WeeklyTrendRow[];
  [key: string]: unknown;
}

export interface DistributorShareRow {
  name: string;
  total_audience: number;
  total_sales: number;
  total_screenings: number;
  audience_share: number;
  sales_share: number;
}

export interface DistributorSharePayload {
  view: "share";
  year: YearOption;
  groupBy: ShareGroupByOption;
  totalAudience: number;
  totalSales: number;
  totalScreenings: number;
  rows: DistributorShareRow[];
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
  | MonthlyBoxofficePayload
  | TopMoviesPayload
  | WeeklyMovieTrendPayload
  | DistributorSharePayload
  | CustomAnalysisPayload;
