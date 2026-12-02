import { useEffect, useState } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart, Doughnut } from "react-chartjs-2";
import type { CustomAnalysisPayload, CustomChartType } from "../../types";
import { formatGenericAxis, formatGenericValue } from "../utils/format";

export interface CustomPreset {
  id: string;
  label: string;
  args: {
    title: string;
    description: string;
    sql: string;
    chartType: CustomChartType;
    xKey: string;
    series: Array<{
      key: string;
      label: string;
      type?: "bar" | "line";
      yAxisId?: "y" | "y1";
    }>;
  };
}

export const CUSTOM_PRESETS: CustomPreset[] = [
  {
    id: "monthly-movies-sales",
    label: "24~25 월별 상영 영화 수 & 매출액",
    args: {
      title: "2024~2025 월별 매출액 및 상영 영화 수 추이",
      description: "월별 박스오피스 총 매출액(막대)과 중복 제외 상영 영화 수(선)를 이중축으로 비교합니다.",
      sql: `SELECT
  FORMAT_DATE('%Y-%m', \`날짜\`) AS ym,
  SUM(\`매출액\`) AS total_sales,
  COUNT(DISTINCT \`영화명\`) AS movie_count
FROM \`{{TABLE}}\`
WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2024, 2025)
GROUP BY ym
ORDER BY ym ASC
LIMIT 24`,
      chartType: "combo",
      xKey: "ym",
      series: [
        { key: "total_sales", label: "월별 매출액", type: "bar", yAxisId: "y" },
        { key: "movie_count", label: "상영 영화 수", type: "line", yAxisId: "y1" },
      ],
    },
  },
  {
    id: "rating-share",
    label: "관람등급별 관객수 & 상영횟수",
    args: {
      title: "관람등급별 관객수 및 상영횟수 비교 (2024~2025)",
      description: "전체 관람가, 12세, 15세, 청소년 관람불가 등 등급별 흥행 규모를 비교합니다.",
      sql: `SELECT
  COALESCE(NULLIF(TRIM(\`등급\`), ''), '미상') AS rating,
  SUM(\`관객수\`) AS total_audience,
  SUM(\`상영횟수\`) AS total_screenings
FROM \`{{TABLE}}\`
WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2024, 2025)
GROUP BY rating
ORDER BY total_audience DESC
LIMIT 10`,
      chartType: "combo",
      xKey: "rating",
      series: [
        { key: "total_audience", label: "총 관객수", type: "bar", yAxisId: "y" },
        { key: "total_screenings", label: "총 상영횟수", type: "line", yAxisId: "y1" },
      ],
    },
  },
  {
    id: "weekday-pattern",
    label: "요일별 일평균 관객수",
    args: {
      title: "요일별 일평균 관객수 패턴 (2024~2025)",
      description: "월요일~일요일 요일별 극장 일평균 총 관객수를 비교합니다.",
      sql: `WITH daily AS (
  SELECT
    \`날짜\` AS dt,
    EXTRACT(DAYOFWEEK FROM \`날짜\`) AS dow,
    SUM(\`관객수\`) AS day_audience
  FROM \`{{TABLE}}\`
  WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2024, 2025)
  GROUP BY dt, dow
)
SELECT
  CASE dow
    WHEN 1 THEN '일'
    WHEN 2 THEN '월'
    WHEN 3 THEN '화'
    WHEN 4 THEN '수'
    WHEN 5 THEN '목'
    WHEN 6 THEN '금'
    ELSE '토'
  END AS weekday_name,
  ROUND(AVG(day_audience)) AS avg_audience
FROM daily
GROUP BY dow, weekday_name
ORDER BY CASE WHEN dow = 1 THEN 8 ELSE dow END ASC`,
      chartType: "bar",
      xKey: "weekday_name",
      series: [{ key: "avg_audience", label: "일평균 관객수" }],
    },
  },
  {
    id: "top-directors",
    label: "감독별 관객수 Top 15",
    args: {
      title: "감독별 누적 관객수 Top 15 (2024~2025)",
      description: "2024~2025년 기간 내 관객수 합계 상위 15명 감독의 흥행 실적을 비교합니다.",
      sql: `SELECT
  COALESCE(NULLIF(TRIM(\`감독\`), ''), '미상') AS director,
  SUM(\`관객수\`) AS total_audience
FROM \`{{TABLE}}\`
WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2024, 2025)
  AND TRIM(IFNULL(\`감독\`, '')) != ''
GROUP BY director
ORDER BY total_audience DESC
LIMIT 15`,
      chartType: "horizontalBar",
      xKey: "director",
      series: [{ key: "total_audience", label: "총 관객수" }],
    },
  },
];

interface CustomChartProps {
  data: CustomAnalysisPayload;
  loading: boolean;
  onRunPreset: (args: CustomPreset["args"]) => void;
}

const SERIES_COLORS = [
  "rgba(37, 99, 235, 0.8)",
  "rgba(244, 63, 94, 0.85)",
  "rgba(16, 185, 129, 0.8)",
  "rgba(245, 158, 11, 0.85)",
  "rgba(124, 58, 237, 0.8)",
  "rgba(8, 145, 178, 0.8)",
];

const SERIES_BORDERS = ["#2563eb", "#e11d48", "#059669", "#d97706", "#7c3aed", "#0891b2"];

const DOUGHNUT_COLORS = [
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#4f46e5",
  "#94a3b8",
];

export function CustomChart({ data, loading, onRunPreset }: CustomChartProps) {
  const [chartType, setChartType] = useState<CustomChartType>(data.chartType);

  useEffect(() => {
    setChartType(data.chartType);
  }, [data.chartType, data.title]);

  const labels = data.rows.map((row) => String(row[data.xKey] ?? "-"));
  const hasSecondaryAxis =
    chartType !== "horizontalBar" &&
    chartType !== "doughnut" &&
    data.series.some((s) => s.yAxisId === "y1");

  const primarySeries = data.series[0];
  const secondarySeries = data.series.find((s) => s.yAxisId === "y1");

  const renderChartBody = () => {
    if (data.rows.length === 0) {
      return <div className="empty-state">조회된 결과가 없습니다.</div>;
    }

    if (chartType === "table") {
      return null;
    }

    if (chartType === "doughnut" && primarySeries) {
      const doughnutData: ChartData<"doughnut", number[], string> = {
        labels,
        datasets: [
          {
            label: primarySeries.label,
            data: data.rows.map((r) => Number(r[primarySeries.key] ?? 0)),
            backgroundColor: data.rows.map(
              (_, idx) => DOUGHNUT_COLORS[idx % DOUGHNUT_COLORS.length]
            ),
            borderWidth: 1,
          },
        ],
      };

      const doughnutOptions: ChartOptions<"doughnut"> = {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "54%",
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const val = Number(ctx.parsed ?? 0);
                return `${ctx.label}: ${formatGenericValue(val, primarySeries.label)}`;
              },
            },
          },
        },
      };

      return (
        <div className="chart-box">
          <Doughnut data={doughnutData} options={doughnutOptions} />
        </div>
      );
    }

    const isHorizontal = chartType === "horizontalBar";
    const baseType: "bar" | "line" = chartType === "line" ? "line" : "bar";

    const chartData: ChartData<"bar" | "line", number[], string> = {
      labels,
      datasets: data.series.map((s, idx) => {
        const dsType: "bar" | "line" =
          chartType === "line"
            ? "line"
            : chartType === "combo"
              ? s.type ?? (idx > 0 ? "line" : "bar")
              : "bar";
        return {
          type: dsType,
          label: s.label,
          data: data.rows.map((r) => Number(r[s.key] ?? 0)),
          backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length],
          borderColor: SERIES_BORDERS[idx % SERIES_BORDERS.length],
          borderWidth: dsType === "line" ? 2.5 : 0,
          pointRadius: dsType === "line" ? 3.5 : 0,
          tension: dsType === "line" ? 0.25 : 0,
          borderRadius: dsType === "bar" ? 4 : 0,
          yAxisID: isHorizontal ? undefined : s.yAxisId ?? "y",
        };
      }),
    };

    const options: ChartOptions<"bar" | "line"> = {
      indexAxis: isHorizontal ? "y" : "x",
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        legend: { position: "top" },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const axisVal = isHorizontal ? ctx.parsed.x : ctx.parsed.y;
              return `${ctx.dataset.label}: ${formatGenericValue(
                Number(axisVal ?? 0),
                ctx.dataset.label ?? ""
              )}`;
            },
          },
        },
      },
      scales: isHorizontal
        ? {
            x: {
              beginAtZero: true,
              ticks: {
                callback: (val) =>
                  formatGenericAxis(Number(val), primarySeries?.label ?? ""),
              },
            },
            y: {
              ticks: { autoSkip: false },
            },
          }
        : {
            y: {
              type: "linear",
              position: "left",
              beginAtZero: true,
              ticks: {
                callback: (val) =>
                  formatGenericAxis(Number(val), primarySeries?.label ?? ""),
              },
            },
            ...(hasSecondaryAxis
              ? {
                  y1: {
                    type: "linear" as const,
                    position: "right" as const,
                    beginAtZero: true,
                    grid: { drawOnChartArea: false },
                    ticks: {
                      callback: (val: string | number) =>
                        formatGenericAxis(Number(val), secondarySeries?.label ?? ""),
                    },
                  },
                }
              : {}),
          },
    };

    return (
      <div className={isHorizontal && data.rows.length > 10 ? "chart-box-tall" : "chart-box"}>
        <Chart<"bar" | "line", number[], string>
          type={baseType}
          data={chartData}
          options={options}
        />
      </div>
    );
  };

  const columns =
    data.rows.length > 0 ? Object.keys(data.rows[0]) : [data.xKey, ...data.series.map((s) => s.key)];

  return (
    <div>
      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="빠른 자유 분석 프리셋">
          {CUSTOM_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={loading}
              className={`seg-btn ${data.title === preset.args.title ? "active" : ""}`}
              onClick={() => onRunPreset(preset.args)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="차트 모양 변경">
          {(
            [
              { value: "combo", label: "복합" },
              { value: "bar", label: "세로 막대" },
              { value: "horizontalBar", label: "가로 막대" },
              { value: "line", label: "라인" },
              { value: "doughnut", label: "도넛" },
              { value: "table", label: "표만" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`seg-btn ${chartType === opt.value ? "active" : ""}`}
              onClick={() => setChartType(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="custom-header">
          <h2>{data.title}</h2>
          {data.description && <p className="chart-hint">{data.description}</p>}
        </div>

        {renderChartBody()}

        {data.rows.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((col) => {
                    const matchedSeries = data.series.find((s) => s.key === col);
                    return <th key={col}>{matchedSeries ? matchedSeries.label : col}</th>;
                  })}
                </tr>
              </thead>
              <tbody>
                {data.rows.slice(0, 50).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {columns.map((col) => {
                      const val = row[col];
                      const matchedSeries = data.series.find((s) => s.key === col);
                      const formatted =
                        typeof val === "number"
                          ? formatGenericValue(val, matchedSeries?.label ?? col)
                          : String(val ?? "-");
                      return <td key={col}>{formatted}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <details className="sql-details">
          <summary>실행된 BigQuery SQL 보기</summary>
          <pre className="sql-code">{data.sql}</pre>
        </details>
      </div>
    </div>
  );
}
