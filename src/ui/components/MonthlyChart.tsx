import { useEffect, useState } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart } from "react-chartjs-2";
import type {
  MonthlyBoxofficePayload,
  MonthlyBoxofficeRow,
  MonthlyMetricOption,
  MonthlyYearOption,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatMovieCount,
  formatSales,
  formatSalesAxis,
} from "../utils/format";

interface MonthlyChartProps {
  data: MonthlyBoxofficePayload;
  loading: boolean;
  onChangeYear: (year: MonthlyYearOption, metric: MonthlyMetricOption) => void;
}

type MonthlyDisplayMode = "timeline" | "yoy" | "origin";

function computeMonthlyAverage(values: number[]): number {
  const nonZero = values.filter((v) => v > 0);
  const divisor = nonZero.length > 0 ? nonZero.length : 1;
  return Math.round(values.reduce((acc, v) => acc + v, 0) / divisor);
}

function getMetricValue(row: MonthlyBoxofficeRow | undefined, metric: MonthlyMetricOption): number {
  if (!row) return 0;
  if (metric === "sales") return row.total_sales;
  if (metric === "movie_count") return row.movie_count;
  return row.total_audience;
}

function getKoreanMetricValue(row: MonthlyBoxofficeRow, metric: MonthlyMetricOption): number {
  if (metric === "sales") return row.korean_sales;
  if (metric === "movie_count") return row.korean_movie_count;
  return row.korean_audience;
}

function getForeignMetricValue(row: MonthlyBoxofficeRow, metric: MonthlyMetricOption): number {
  if (metric === "sales") return row.foreign_sales;
  if (metric === "movie_count") return row.foreign_movie_count;
  return row.foreign_audience;
}

function formatByMetric(value: number, metric: MonthlyMetricOption): string {
  if (metric === "sales") return formatSales(value);
  if (metric === "movie_count") return formatMovieCount(value);
  return formatAudience(value);
}

function formatAxisByMetric(value: number, metric: MonthlyMetricOption): string {
  if (metric === "sales") return formatSalesAxis(value);
  if (metric === "movie_count") return `${Math.round(value).toLocaleString("ko-KR")}편`;
  return formatAudienceAxis(value);
}

function getMetricLabel(metric: MonthlyMetricOption): string {
  if (metric === "sales") return "매출액";
  if (metric === "movie_count") return "상영 영화 수";
  return "관객수";
}

export function MonthlyChart({ data, loading, onChangeYear }: MonthlyChartProps) {
  const [metric, setMetric] = useState<MonthlyMetricOption>(data.metric ?? "audience");
  const [displayMode, setDisplayMode] = useState<MonthlyDisplayMode>("timeline");

  useEffect(() => {
    if (data.metric) {
      setMetric(data.metric);
    }
  }, [data.metric]);

  const sortedRows = [...data.rows].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );

  const monthNumbers = Array.from({ length: 12 }, (_, i) => i + 1);
  const findRow = (yr: number, m: number) =>
    data.rows.find((r) => r.year === yr && r.month === m);

  const y2024Vals = monthNumbers.map((m) => getMetricValue(findRow(2024, m), metric));
  const y2025Vals = monthNumbers.map((m) => getMetricValue(findRow(2025, m), metric));
  const avg2024 = computeMonthlyAverage(y2024Vals);
  const avg2025 = computeMonthlyAverage(y2025Vals);

  const totalAudience = data.rows.reduce((sum, r) => sum + r.total_audience, 0);
  const totalSales = data.rows.reduce((sum, r) => sum + r.total_sales, 0);
  const avgMovieCount = computeMonthlyAverage(data.rows.map((r) => r.movie_count));
  const totalKoreanMetric = sortedRows.reduce((sum, r) => sum + getKoreanMetricValue(r, metric), 0);
  const totalMetricSum = sortedRows.reduce((sum, r) => sum + getMetricValue(r, metric), 0);
  const koreanRatio =
    totalMetricSum > 0 ? ((totalKoreanMetric / totalMetricSum) * 100).toFixed(1) : "0.0";

  const metricLabel = getMetricLabel(metric);
  let chartData: ChartData<"bar" | "line", number[], string>;

  if (displayMode === "timeline") {
    const labels = sortedRows.map((r) =>
      data.year === "ALL"
        ? `${String(r.year).slice(-2)}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`
    );
    const values = sortedRows.map((r) => getMetricValue(r, metric));
    const periodAvg = computeMonthlyAverage(values);
    const barColors = sortedRows.map((r) =>
      r.year === 2025 ? "rgba(244, 63, 94, 0.78)" : "rgba(37, 99, 235, 0.78)"
    );

    chartData = {
      labels,
      datasets: [
        {
          type: "bar",
          label: `월별 ${metricLabel} (파랑:2024 / 분홍:2025)`,
          data: values,
          backgroundColor: barColors,
          borderRadius: 4,
        },
        {
          type: "line",
          label: `기간 월평균 (${formatByMetric(periodAvg, metric)})`,
          data: Array(sortedRows.length).fill(periodAvg),
          borderColor: "#334155",
          borderWidth: 2,
          borderDash: [6, 6],
          pointRadius: 0,
          fill: false,
        },
      ],
    };
  } else if (displayMode === "yoy") {
    const labels = monthNumbers.map((m) => `${m}월`);
    const datasets: ChartData<"bar" | "line", number[], string>["datasets"] = [];

    if (data.year === "ALL" || data.year === "2024") {
      datasets.push({
        type: "bar",
        label: `2024년 월별 ${metricLabel}`,
        data: y2024Vals,
        backgroundColor: "rgba(37, 99, 235, 0.78)",
        borderRadius: 4,
      });
      datasets.push({
        type: "line",
        label: `2024년 월평균 (${formatByMetric(avg2024, metric)})`,
        data: Array(12).fill(avg2024),
        borderColor: "#1d4ed8",
        borderWidth: 2,
        borderDash: [6, 6],
        pointRadius: 0,
        fill: false,
      });
    }

    if (data.year === "ALL" || data.year === "2025") {
      datasets.push({
        type: "bar",
        label: `2025년 월별 ${metricLabel}`,
        data: y2025Vals,
        backgroundColor: "rgba(244, 63, 94, 0.78)",
        borderRadius: 4,
      });
      datasets.push({
        type: "line",
        label: `2025년 월평균 (${formatByMetric(avg2025, metric)})`,
        data: Array(12).fill(avg2025),
        borderColor: "#be123c",
        borderWidth: 2,
        borderDash: [4, 4],
        pointRadius: 0,
        fill: false,
      });
    }

    chartData = { labels, datasets };
  } else {
    const labels = sortedRows.map((r) =>
      data.year === "ALL"
        ? `${String(r.year).slice(-2)}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`
    );
    const koreanData = sortedRows.map((r) => getKoreanMetricValue(r, metric));
    const foreignData = sortedRows.map((r) => getForeignMetricValue(r, metric));
    const periodAvg = computeMonthlyAverage(
      sortedRows.map((r) => getMetricValue(r, metric))
    );

    chartData = {
      labels,
      datasets: [
        {
          type: "bar",
          label: `한국영화 ${metricLabel}`,
          data: koreanData,
          backgroundColor: "rgba(16, 185, 129, 0.82)",
          stack: "origin",
          borderRadius: 2,
        },
        {
          type: "bar",
          label: `외국영화 ${metricLabel}`,
          data: foreignData,
          backgroundColor: "rgba(245, 158, 11, 0.82)",
          stack: "origin",
          borderRadius: 2,
        },
        {
          type: "line",
          label: `기간 월평균 (${formatByMetric(periodAvg, metric)})`,
          data: Array(sortedRows.length).fill(periodAvg),
          borderColor: "#334155",
          borderWidth: 2,
          borderDash: [6, 6],
          pointRadius: 0,
          fill: false,
        },
      ],
    };
  }

  const options: ChartOptions<"bar" | "line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: "index",
      intersect: false,
    },
    plugins: {
      legend: {
        position: "top",
      },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const val = Number(ctx.parsed.y ?? 0);
            return `${ctx.dataset.label}: ${formatByMetric(val, metric)}`;
          },
          afterBody: (items) => {
            if (items.length === 0) return [];
            const idx = items[0].dataIndex;
            if (displayMode === "yoy" && data.year === "ALL") {
              const v24 = y2024Vals[idx] ?? 0;
              const v25 = y2025Vals[idx] ?? 0;
              if (v24 > 0 && v25 > 0) {
                const yoy = (((v25 - v24) / v24) * 100).toFixed(1);
                const sign = Number(yoy) >= 0 ? "+" : "";
                return [`YoY 증감률 (24→25): ${sign}${yoy}%`];
              }
            }
            if (displayMode === "timeline") {
              const row = sortedRows[idx];
              const prevRow = idx > 0 ? sortedRows[idx - 1] : undefined;
              const lines: string[] = [];
              if (row && prevRow) {
                const cur = getMetricValue(row, metric);
                const prev = getMetricValue(prevRow, metric);
                if (prev > 0) {
                  const mom = (((cur - prev) / prev) * 100).toFixed(1);
                  lines.push(`전월 대비(MoM): ${Number(mom) >= 0 ? "+" : ""}${mom}%`);
                }
              }
              if (row && row.year === 2025) {
                const prevYear = getMetricValue(findRow(2024, row.month), metric);
                const cur = getMetricValue(row, metric);
                if (prevYear > 0) {
                  const yoy = (((cur - prevYear) / prevYear) * 100).toFixed(1);
                  lines.push(`전년 동월 대비(YoY): ${Number(yoy) >= 0 ? "+" : ""}${yoy}%`);
                }
              }
              return lines;
            }
            return [];
          },
        },
      },
    },
    scales: {
      x: {
        stacked: displayMode === "origin",
      },
      y: {
        stacked: displayMode === "origin",
        beginAtZero: true,
        ticks: {
          callback: (val) => formatAxisByMetric(Number(val), metric),
        },
      },
    },
  };

  return (
    <div>
      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="연도 선택">
          {(
            [
              { value: "ALL", label: "2024~2025 전체" },
              { value: "2024", label: "2024년" },
              { value: "2025", label: "2025년" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={loading}
              className={`seg-btn ${data.year === opt.value ? "active" : ""}`}
              onClick={() => onChangeYear(opt.value, metric)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="지표 선택">
          {(
            [
              { value: "audience", label: "관객수" },
              { value: "sales", label: "매출액" },
              { value: "movie_count", label: "상영 영화 수" },
            ] as const
          ).map((mOpt) => (
            <button
              key={mOpt.value}
              type="button"
              className={`seg-btn ${metric === mOpt.value ? "active" : ""}`}
              onClick={() => setMetric(mOpt.value)}
            >
              {mOpt.label}
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="차트 보기 모드">
          <button
            type="button"
            className={`seg-btn ${displayMode === "timeline" ? "active" : ""}`}
            onClick={() => setDisplayMode("timeline")}
          >
            24~25 연속 추이
          </button>
          <button
            type="button"
            className={`seg-btn ${displayMode === "yoy" ? "active" : ""}`}
            onClick={() => setDisplayMode("yoy")}
          >
            동월 비교 (YoY)
          </button>
          <button
            type="button"
            className={`seg-btn ${displayMode === "origin" ? "active" : ""}`}
            onClick={() => setDisplayMode("origin")}
          >
            국적별 비중
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">조회 기간 총 관객수</div>
          <div className="kpi-value">{formatAudience(totalAudience)}</div>
          <div className="kpi-sub">집계 월수 {data.rows.length}개월</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">조회 기간 총 매출액</div>
          <div className="kpi-value">{formatSales(totalSales)}</div>
          <div className="kpi-sub">박스오피스 합산</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">월평균 상영 영화 수</div>
          <div className="kpi-value">{formatMovieCount(avgMovieCount)}</div>
          <div className="kpi-sub">월별 중복 제외 기준</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">한국영화 비중 ({metricLabel})</div>
          <div className="kpi-value">{koreanRatio}%</div>
          <div className="kpi-sub">한국영화 {formatByMetric(totalKoreanMetric, metric)}</div>
        </div>
        {data.year !== "2025" && (
          <div className="kpi-card">
            <div className="kpi-label">2024년 월평균 {metricLabel}</div>
            <div className="kpi-value">{formatByMetric(avg2024, metric)}</div>
            <div className="kpi-sub">2024 기준선</div>
          </div>
        )}
        {data.year !== "2024" && (
          <div className="kpi-card">
            <div className="kpi-label">2025년 월평균 {metricLabel}</div>
            <div className="kpi-value">{formatByMetric(avg2025, metric)}</div>
            <div className="kpi-sub">2025 기준선</div>
          </div>
        )}
      </div>

      <div className="panel">
        <p className="chart-hint">
          {displayMode === "timeline"
            ? `2024.01~2025.12 월별 ${metricLabel}을 시간순으로 연결해 확인합니다. (전월·전년 동월 증감률은 툴팁 참조)`
            : displayMode === "yoy"
              ? `1~12월 동월 기준으로 2024년과 2025년 ${metricLabel} 및 연평균 점선을 비교합니다.`
              : `한국영화(대표국적='한국')와 외국영화의 월별 ${metricLabel} 비중을 누적 막대로 확인합니다.`}
        </p>
        {data.rows.length === 0 ? (
          <div className="empty-state">해당 기간에 조회된 월별 데이터가 없습니다.</div>
        ) : (
          <div className="chart-box">
            <Chart<"bar" | "line", number[], string> type="bar" data={chartData} options={options} />
          </div>
        )}
      </div>
    </div>
  );
}
