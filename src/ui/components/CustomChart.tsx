import { useEffect, useState, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart, Doughnut } from "react-chartjs-2";
import {
  DEFAULT_DATA_RANGE,
  type CustomAnalysisPayload,
  type CustomChartType,
  type DataYearRange,
  type SheetExportSpec,
} from "../../types";
import { formatGenericAxis, formatGenericValue } from "../utils/format";
import { buildCustomSheetSpec } from "../utils/sheetExport";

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

export function buildCustomPresets(dataRange: DataYearRange = DEFAULT_DATA_RANGE): CustomPreset[] {
  const minYear = dataRange.minYear;
  const maxYear = dataRange.maxYear;
  const yearCount = Math.max(1, maxYear - minYear + 1);
  const shortRange = `${String(minYear).slice(-2)}~${String(maxYear).slice(-2)}`;
  const fullRange = `${minYear}~${maxYear}`;
  const recentStart = Math.max(minYear, maxYear - 1);
  const recentRange = recentStart === maxYear ? String(maxYear) : `${recentStart}~${maxYear}`;
  const recentShort =
    recentStart === maxYear
      ? String(maxYear).slice(-2)
      : `${String(recentStart).slice(-2)}~${String(maxYear).slice(-2)}`;
  const recentYearsSql =
    recentStart === maxYear ? String(maxYear) : `${recentStart}, ${maxYear}`;
  const limitRows = Math.min(200, Math.max(20, yearCount + 4));

  return [
    {
      id: "atp-vs-audience",
      label: `${shortRange} 객단가 vs 관객수`,
      args: {
        title: `${fullRange} 연도별 평균 티켓가(객단가) 및 관객수 추이`,
        description: `관람료 상승에 따른 객단가(빨간선)와 연간 총 관객수(막대)의 역설적 괴리를 ${yearCount}년간 추적합니다.`,
        sql: `SELECT
  CAST(EXTRACT(YEAR FROM \`날짜\`) AS STRING) AS yr,
  SUM(\`관객수\`) AS total_audience,
  ROUND(SAFE_DIVIDE(SUM(\`매출액\`), SUM(\`관객수\`))) AS avg_ticket_price
FROM \`{{TABLE}}\`
WHERE \`날짜\` BETWEEN DATE(${minYear}, 1, 1) AND DATE(${maxYear}, 12, 31)
GROUP BY yr
ORDER BY yr ASC
LIMIT ${limitRows}`,
        chartType: "combo",
        xKey: "yr",
        series: [
          { key: "total_audience", label: "연간 총 관객수", type: "bar", yAxisId: "y" },
          { key: "avg_ticket_price", label: "평균 티켓가(객단가)", type: "line", yAxisId: "y1" },
        ],
      },
    },
    {
      id: "mid-tier-collapse",
      label: "중박(100~500만) 영화 실종",
      args: {
        title: "연도별 상영 편수 vs 100만 돌파 및 중박(100~500만) 영화 수",
        description:
          "전체 상영 영화 편수(막대) 대비 100~500만 허리 영화 편수(선)가 팬데믹 이후 어떻게 급감했는지 확인합니다.",
        sql: `WITH movie_yr AS (
  SELECT
    EXTRACT(YEAR FROM \`날짜\`) AS yr,
    \`영화명\` AS movie_name,
    \`개봉일\` AS release_date,
    SUM(\`관객수\`) AS aud
  FROM \`{{TABLE}}\`
  WHERE \`날짜\` BETWEEN DATE(${minYear}, 1, 1) AND DATE(${maxYear}, 12, 31)
  GROUP BY yr, movie_name, release_date
)
SELECT
  CAST(yr AS STRING) AS yr,
  COUNT(*) AS total_movies,
  COUNTIF(aud >= 1000000 AND aud < 5000000) AS mid_hit_movies,
  COUNTIF(aud >= 1000000) AS over_1m_movies
FROM movie_yr
GROUP BY yr
ORDER BY yr ASC
LIMIT ${limitRows}`,
        chartType: "combo",
        xKey: "yr",
        series: [
          { key: "total_movies", label: "전체 상영 편수", type: "bar", yAxisId: "y" },
          { key: "mid_hit_movies", label: "중박(100~500만) 편수", type: "line", yAxisId: "y1" },
          { key: "over_1m_movies", label: "100만+ 돌파 편수", type: "line", yAxisId: "y1" },
        ],
      },
    },
    {
      id: "weekday-shift",
      label: `황금기(19) vs 최근(${recentShort}) 요일 패턴`,
      args: {
        title: `요일별 일평균 관객수 변화: 황금기(2019) vs 최근(${recentRange})`,
        description: `월~일요일 요일별 극장 방문 집중도가 팬데믹 이전(2019)과 최근(${recentRange}) 사이에 어떻게 달라졌는지 비교합니다.`,
        sql: `WITH daily AS (
  SELECT
    \`날짜\` AS dt,
    EXTRACT(YEAR FROM \`날짜\`) AS yr,
    EXTRACT(DAYOFWEEK FROM \`날짜\`) AS dow,
    SUM(\`관객수\`) AS day_audience
  FROM \`{{TABLE}}\`
  WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2019, ${recentYearsSql})
  GROUP BY dt, yr, dow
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
  ROUND(AVG(CASE WHEN yr = 2019 THEN day_audience END)) AS golden_2019,
  ROUND(AVG(CASE WHEN yr IN (${recentYearsSql}) THEN day_audience END)) AS recent_avg
FROM daily
GROUP BY dow, weekday_name
ORDER BY CASE WHEN dow = 1 THEN 8 ELSE dow END ASC
LIMIT 7`,
        chartType: "bar",
        xKey: "weekday_name",
        series: [
          { key: "golden_2019", label: "2019년 일평균 관객수" },
          { key: "recent_avg", label: `${recentRange} 일평균 관객수` },
        ],
      },
    },
    {
      id: "top-directors-alltime",
      label: "역대 티켓파워 감독 Top 15",
      args: {
        title: `${fullRange} 역대 누적 관객수 감독 Top 15`,
        description: `${yearCount}년간 극장에서 가장 많은 관객을 동원한 상위 15명 감독의 누적 실적입니다.`,
        sql: `SELECT
  TRIM(SPLIT(TRIM(\`감독\`), ',')[OFFSET(0)]) AS director,
  SUM(\`관객수\`) AS total_audience
FROM \`{{TABLE}}\`
WHERE \`날짜\` BETWEEN DATE(${minYear}, 1, 1) AND DATE(${maxYear}, 12, 31)
  AND TRIM(IFNULL(\`감독\`, '')) != ''
GROUP BY director
ORDER BY total_audience DESC
LIMIT 15`,
        chartType: "horizontalBar",
        xKey: "director",
        series: [{ key: "total_audience", label: "누적 관객수" }],
      },
    },
    {
      id: "screen-efficiency-top15",
      label: "최대 스크린수 & 회당 관객 효율",
      args: {
        title: "역대 최대 스크린 동원 Top 15 및 회당 관객 효율",
        description:
          "스크린 수 상위 15편의 최대 확보 스크린 수(막대)와 상영 회당 평균 관객수(선)를 비교해 스크린 편중 대비 실속을 봅니다.",
        sql: `SELECT
  \`영화명\` AS movie_name,
  MAX(\`스크린수\`) AS max_screens,
  ROUND(SAFE_DIVIDE(SUM(\`관객수\`), SUM(\`상영횟수\`)), 1) AS aud_per_screening
FROM \`{{TABLE}}\`
WHERE \`날짜\` BETWEEN DATE(${minYear}, 1, 1) AND DATE(${maxYear}, 12, 31)
GROUP BY movie_name, \`개봉일\`
HAVING SUM(\`관객수\`) >= 1000000
ORDER BY max_screens DESC
LIMIT 15`,
        chartType: "combo",
        xKey: "movie_name",
        series: [
          { key: "max_screens", label: "최대 스크린수", type: "bar", yAxisId: "y" },
          { key: "aud_per_screening", label: "회당 관객수", type: "line", yAxisId: "y1" },
        ],
      },
    },
    {
      id: "jp-animation-rise",
      label: `일본 영화·애니 약진 (${shortRange})`,
      args: {
        title: `${fullRange} 일본 영화 관객수 및 시장 점유율(%) 추이`,
        description: `${yearCount}년간 일본 영화(극장판 애니메이션 중심)의 연도별 관객수와 전체 박스오피스 내 점유율 변화를 추적합니다.`,
        sql: `SELECT
  CAST(EXTRACT(YEAR FROM \`날짜\`) AS STRING) AS yr,
  SUM(CASE WHEN \`대표국적\` = '일본' THEN \`관객수\` ELSE 0 END) AS jp_audience,
  ROUND(SAFE_DIVIDE(SUM(CASE WHEN \`대표국적\` = '일본' THEN \`관객수\` ELSE 0 END), SUM(\`관객수\`)) * 100, 1) AS jp_share_pct
FROM \`{{TABLE}}\`
WHERE \`날짜\` BETWEEN DATE(${minYear}, 1, 1) AND DATE(${maxYear}, 12, 31)
GROUP BY yr
ORDER BY yr ASC
LIMIT ${limitRows}`,
        chartType: "combo",
        xKey: "yr",
        series: [
          { key: "jp_audience", label: "일본영화 관객수", type: "bar", yAxisId: "y" },
          { key: "jp_share_pct", label: "일본영화 점유율(%)", type: "line", yAxisId: "y1" },
        ],
      },
    },
  ];
}

export const CUSTOM_PRESETS: CustomPreset[] = buildCustomPresets(DEFAULT_DATA_RANGE);

interface CustomChartProps {
  data: CustomAnalysisPayload;
  dataRange?: DataYearRange;
  loading: boolean;
  onRunPreset: (args: CustomPreset["args"]) => void;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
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

export function CustomChart({
  data,
  dataRange = DEFAULT_DATA_RANGE,
  loading,
  onRunPreset,
  exportBuilderRef,
}: CustomChartProps) {
  const [chartType, setChartType] = useState<CustomChartType>(data.chartType);
  const presets = buildCustomPresets(dataRange);

  if (exportBuilderRef) {
    exportBuilderRef.current = () => buildCustomSheetSpec(data, { chartType });
  }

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
      interaction: { mode: "index", intersect: false },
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
        <div
          className="btn-group"
          role="group"
          aria-label={`${dataRange.minYear}~${dataRange.maxYear} 저널리즘 분석 프리셋`}
        >
          {presets.map((preset) => (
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
