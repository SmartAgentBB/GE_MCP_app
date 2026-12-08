import type { MonthlyBoxofficeRow, MonthlyMetricOption } from "../../types";

export function computeMonthlyAverage(values: number[]): number {
  const nonZero = values.filter((v) => v > 0);
  const divisor = nonZero.length > 0 ? nonZero.length : 1;
  return Math.round(values.reduce((acc, v) => acc + v, 0) / divisor);
}

export function computeMovingAverage(values: number[], windowSize: number): (number | null)[] {
  return values.map((_, idx) => {
    if (idx < windowSize - 1) return null;
    const slice = values.slice(idx - windowSize + 1, idx + 1);
    return Math.round(slice.reduce((a, b) => a + b, 0) / slice.length);
  });
}

export function getMonthlyMetricValue(
  row:
    | Pick<MonthlyBoxofficeRow, "total_audience" | "total_sales" | "movie_count" | "avg_ticket_price">
    | undefined,
  metric: MonthlyMetricOption
): number {
  if (!row) return 0;
  if (metric === "sales") return row.total_sales;
  if (metric === "movie_count") return row.movie_count;
  if (metric === "atp") return row.avg_ticket_price;
  return row.total_audience;
}

export function getMonthlyKoreanValue(
  row: MonthlyBoxofficeRow,
  metric: MonthlyMetricOption
): number {
  if (metric === "sales") return row.korean_sales;
  if (metric === "movie_count") return row.korean_movie_count;
  if (metric === "atp") {
    return row.korean_audience > 0 ? Math.round(row.korean_sales / row.korean_audience) : 0;
  }
  return row.korean_audience;
}

export function getMonthlyForeignValue(
  row: MonthlyBoxofficeRow,
  metric: MonthlyMetricOption
): number {
  if (metric === "sales") return row.foreign_sales;
  if (metric === "movie_count") return row.foreign_movie_count;
  if (metric === "atp") {
    return row.foreign_audience > 0 ? Math.round(row.foreign_sales / row.foreign_audience) : 0;
  }
  return row.foreign_audience;
}

export function getMonthlyMetricLabel(metric: MonthlyMetricOption): string {
  if (metric === "sales") return "매출액";
  if (metric === "movie_count") return "상영 영화 수";
  if (metric === "atp") return "평균 티켓가(객단가)";
  return "관객수";
}
