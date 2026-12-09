import { useEffect, useState, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart } from "react-chartjs-2";
import {
  DEFAULT_DATA_RANGE,
  type DataYearRange,
  type MonthlyBoxofficePayload,
  type MonthlyBoxofficeRow,
  type MonthlyDisplayMode,
  type MonthlyMetricOption,
  type SheetExportSpec,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatMovieCount,
  formatSales,
  formatSalesAxis,
  formatSignedPercent,
  formatTicketPrice,
  formatTicketPriceAxis,
} from "../utils/format";
import {
  computeMonthlyAverage,
  computeMovingAverage,
  getMonthlyForeignValue as getForeignMetricValue,
  getMonthlyKoreanValue as getKoreanMetricValue,
  getMonthlyMetricLabel as getMetricLabel,
  getMonthlyMetricValue as getMetricValue,
} from "../utils/monthlyMetrics";
import { buildMonthlySheetSpec } from "../utils/sheetExport";
import { EraQuickBar, YearRangePicker } from "./PeriodControls";

interface MonthlyChartProps {
  data: MonthlyBoxofficePayload;
  dataRange?: DataYearRange;
  loading: boolean;
  onChangeParams: (
    startYear: number,
    endYear: number,
    compareTarget: string,
    metric: MonthlyMetricOption,
    displayMode: MonthlyDisplayMode
  ) => void;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
}

const YEAR_PALETTE = [
  "rgba(37, 99, 235, 0.78)",
  "rgba(244, 63, 94, 0.78)",
  "rgba(16, 185, 129, 0.78)",
  "rgba(245, 158, 11, 0.78)",
  "rgba(124, 58, 237, 0.78)",
  "rgba(8, 145, 178, 0.78)",
];

function formatByMetric(value: number, metric: MonthlyMetricOption): string {
  if (metric === "sales") return formatSales(value);
  if (metric === "movie_count") return formatMovieCount(value);
  if (metric === "atp") return formatTicketPrice(value);
  return formatAudience(value);
}

function formatCompactCell(value: number, metric: MonthlyMetricOption): string {
  if (value <= 0) return "-";
  if (metric === "sales") {
    return value >= 100_000_000
      ? `${Math.round(value / 100_000_000).toLocaleString("ko-KR")}억`
      : formatSales(value);
  }
  if (metric === "movie_count") return `${Math.round(value)}편`;
  if (metric === "atp") return `${Math.round(value).toLocaleString("ko-KR")}`;
  return value >= 10_000
    ? `${Math.round(value / 10_000).toLocaleString("ko-KR")}만`
    : `${Math.round(value)}`;
}

function formatAxisByMetric(value: number, metric: MonthlyMetricOption): string {
  if (metric === "sales") return formatSalesAxis(value);
  if (metric === "movie_count") return `${Math.round(value).toLocaleString("ko-KR")}편`;
  if (metric === "atp") return formatTicketPriceAxis(value);
  return formatAudienceAxis(value);
}

export function MonthlyChart({
  data,
  dataRange = DEFAULT_DATA_RANGE,
  loading,
  onChangeParams,
  exportBuilderRef,
}: MonthlyChartProps) {
  const [metric, setMetric] = useState<MonthlyMetricOption>(data.metric ?? "audience");
  const [displayMode, setDisplayMode] = useState<MonthlyDisplayMode>(
    data.displayMode ?? "timeline"
  );
  const [baseYear, setBaseYear] = useState<number>(data.endYear);

  useEffect(() => {
    if (data.metric) {
      setMetric(data.metric);
    }
  }, [data.metric]);

  useEffect(() => {
    if (data.displayMode) {
      setDisplayMode(data.displayMode);
    }
  }, [data.displayMode]);

  useEffect(() => {
    if (baseYear < data.startYear || baseYear > data.endYear) {
      setBaseYear(data.endYear);
    }
  }, [data.startYear, data.endYear, baseYear]);

  const sortedRows = [...data.rows].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );
  const monthNumbers = Array.from({ length: 12 }, (_, i) => i + 1);
  const rowByYearMonth = new Map<string, MonthlyBoxofficeRow>();
  for (const r of sortedRows) {
    rowByYearMonth.set(`${r.year}-${r.month}`, r);
  }
  const findRow = (yr: number, m: number) => rowByYearMonth.get(`${yr}-${m}`);

  const totalAudience = sortedRows.reduce((sum, r) => sum + r.total_audience, 0);
  const totalSales = sortedRows.reduce((sum, r) => sum + r.total_sales, 0);
  const avgTicketPrice = totalAudience > 0 ? Math.round(totalSales / totalAudience) : 0;
  const avgMovieCount = computeMonthlyAverage(sortedRows.map((r) => r.movie_count));
  const totalKoreanAud = sortedRows.reduce((sum, r) => sum + r.korean_audience, 0);
  const koreanRatio =
    totalAudience > 0 ? ((totalKoreanAud / totalAudience) * 100).toFixed(1) : "0.0";

  const metricLabel = getMetricLabel(metric);
  const yearsInRows = Array.from(new Set(sortedRows.map((r) => r.year))).sort((a, b) => a - b);
  const effectiveBaseYear = yearsInRows.includes(baseYear)
    ? baseYear
    : yearsInRows[yearsInRows.length - 1] ?? data.endYear;

  if (exportBuilderRef) {
    exportBuilderRef.current = () =>
      buildMonthlySheetSpec(data, {
        metric,
        displayMode,
        baseYear: effectiveBaseYear,
      });
  }

  const baseVals = monthNumbers.map((m) =>
    getMetricValue(findRow(effectiveBaseYear, m), metric)
  );
  const compareRows = data.compareRows ?? [];
  const compareLabel = compareRows[0]?.label ?? `${data.compareTarget}`;
  const compareVals = monthNumbers.map((m) => {
    const match = compareRows.find((r) => r.month === m);
    return getMetricValue(match, metric);
  });

  const avgBase = computeMonthlyAverage(baseVals);
  const avgCompare = computeMonthlyAverage(compareVals);
  const isLongTimeline = sortedRows.length > 36;

  let chartData: ChartData<"bar" | "line", (number | null)[], string> = {
    labels: [],
    datasets: [],
  };

  if (displayMode === "timeline") {
    const labels = sortedRows.map((r) =>
      yearsInRows.length > 1
        ? `${String(r.year).slice(-2)}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`
    );
    const values = sortedRows.map((r) => getMetricValue(r, metric));
    const periodAvg = computeMonthlyAverage(values);

    if (isLongTimeline) {
      const ma12 = computeMovingAverage(values, 12);
      chartData = {
        labels,
        datasets: [
          {
            type: "line",
            label: `월별 ${metricLabel}`,
            data: values,
            borderColor: "rgba(37, 99, 235, 0.88)",
            backgroundColor: "rgba(37, 99, 235, 0.14)",
            borderWidth: 1.8,
            pointRadius: 1.5,
            pointHoverRadius: 4,
            fill: true,
            tension: 0.18,
          },
          {
            type: "line",
            label: "12개월 이동평균선",
            data: ma12,
            borderColor: "#e11d48",
            borderWidth: 2.2,
            borderDash: [5, 4],
            pointRadius: 0,
            fill: false,
            tension: 0.25,
          },
        ],
      };
    } else {
      const yearIdxMap = new Map(yearsInRows.map((y, idx) => [y, idx]));
      const barColors = sortedRows.map(
        (r) => YEAR_PALETTE[(yearIdxMap.get(r.year) ?? 0) % YEAR_PALETTE.length]
      );
      chartData = {
        labels,
        datasets: [
          {
            type: "bar",
            label: `월별 ${metricLabel}`,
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
    }
  } else if (displayMode === "yoy") {
    const labels = monthNumbers.map((m) => `${m}월`);
    chartData = {
      labels,
      datasets: [
        {
          type: "bar",
          label: `${effectiveBaseYear}년 월별 ${metricLabel}`,
          data: baseVals,
          backgroundColor: "rgba(37, 99, 235, 0.8)",
          borderRadius: 4,
        },
        {
          type: "bar",
          label: `${compareLabel} ${metricLabel}`,
          data: compareVals,
          backgroundColor: "rgba(244, 63, 94, 0.72)",
          borderRadius: 4,
        },
        {
          type: "line",
          label: `${effectiveBaseYear} 월평균 (${formatByMetric(avgBase, metric)})`,
          data: Array(12).fill(avgBase),
          borderColor: "#1d4ed8",
          borderWidth: 2,
          borderDash: [6, 6],
          pointRadius: 0,
          fill: false,
        },
        {
          type: "line",
          label: `${compareLabel} 월평균 (${formatByMetric(avgCompare, metric)})`,
          data: Array(12).fill(avgCompare),
          borderColor: "#be123c",
          borderWidth: 2,
          borderDash: [4, 4],
          pointRadius: 0,
          fill: false,
        },
      ],
    };
  } else if (displayMode === "origin") {
    const labels = sortedRows.map((r) =>
      yearsInRows.length > 1
        ? `${String(r.year).slice(-2)}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`
    );
    const koreanData = sortedRows.map((r) => getKoreanMetricValue(r, metric));
    const foreignData = sortedRows.map((r) => getForeignMetricValue(r, metric));

    if (metric === "atp") {
      chartData = {
        labels,
        datasets: [
          {
            type: "line",
            label: "한국영화 객단가",
            data: koreanData,
            borderColor: "#10b981",
            backgroundColor: "#10b981",
            borderWidth: 2.2,
            pointRadius: isLongTimeline ? 1.5 : 3,
          },
          {
            type: "line",
            label: "외국영화 객단가",
            data: foreignData,
            borderColor: "#f59e0b",
            backgroundColor: "#f59e0b",
            borderWidth: 2.2,
            pointRadius: isLongTimeline ? 1.5 : 3,
          },
        ],
      };
    } else {
      chartData = {
        labels,
        datasets: [
          {
            type: isLongTimeline ? "line" : "bar",
            label: `한국영화 ${metricLabel}`,
            data: koreanData,
            backgroundColor: "rgba(16, 185, 129, 0.78)",
            borderColor: "#059669",
            fill: isLongTimeline,
            stack: "origin",
            borderRadius: isLongTimeline ? 0 : 2,
            pointRadius: isLongTimeline ? 0 : undefined,
          },
          {
            type: isLongTimeline ? "line" : "bar",
            label: `외국영화 ${metricLabel}`,
            data: foreignData,
            backgroundColor: "rgba(245, 158, 11, 0.78)",
            borderColor: "#d97706",
            fill: isLongTimeline,
            stack: "origin",
            borderRadius: isLongTimeline ? 0 : 2,
            pointRadius: isLongTimeline ? 0 : undefined,
          },
        ],
      };
    }
  }

  const options: ChartOptions<"bar" | "line"> = {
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
            if (ctx.parsed.y === null || ctx.parsed.y === undefined) return "";
            return `${ctx.dataset.label}: ${formatByMetric(Number(ctx.parsed.y), metric)}`;
          },
          afterBody: (items) => {
            if (items.length === 0) return [];
            const idx = items[0].dataIndex;
            if (displayMode === "yoy") {
              const bVal = baseVals[idx] ?? 0;
              const cVal = compareVals[idx] ?? 0;
              if (bVal > 0 && cVal > 0) {
                const diffPct = ((bVal - cVal) / cVal) * 100;
                const ratioPct = (bVal / cVal) * 100;
                return [
                  `${compareLabel} 대비 증감: ${formatSignedPercent(diffPct)} (수준 ${ratioPct.toFixed(1)}%)`,
                ];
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
                  lines.push(`전월 대비(MoM): ${formatSignedPercent(((cur - prev) / prev) * 100)}`);
                }
              }
              if (row) {
                const prevYearRow = findRow(row.year - 1, row.month);
                const prevYear = getMetricValue(prevYearRow, metric);
                const cur = getMetricValue(row, metric);
                if (prevYear > 0) {
                  lines.push(
                    `전년 동월 대비(YoY): ${formatSignedPercent(((cur - prevYear) / prevYear) * 100)}`
                  );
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
        stacked: displayMode === "origin" && metric !== "atp",
        ticks: {
          maxRotation: isLongTimeline ? 0 : 45,
          autoSkip: true,
          maxTicksLimit: isLongTimeline ? 18 : 24,
        },
      },
      y: {
        stacked: displayMode === "origin" && metric !== "atp",
        beginAtZero: metric !== "atp",
        ticks: {
          callback: (val) => formatAxisByMetric(Number(val), metric),
        },
      },
    },
  };

  // Heatmap matrix data (rows sorted descending by year)
  const yearsDesc = [...yearsInRows].sort((a, b) => b - a);
  const heatmapValues = sortedRows.map((r) => getMetricValue(r, metric)).filter((v) => v > 0);
  const heatmapMin = heatmapValues.length > 0 ? Math.min(...heatmapValues) : 0;
  const heatmapMax = heatmapValues.length > 0 ? Math.max(...heatmapValues) : 1;

  const peakShareByYear = new Map<number, number>();
  for (const yr of yearsDesc) {
    const yrRows = sortedRows.filter((r) => r.year === yr);
    const totalYr = yrRows.reduce((s, r) => s + r.total_audience, 0);
    const peakAud = yrRows
      .filter((r) => [1, 7, 8, 12].includes(r.month))
      .reduce((s, r) => s + r.total_audience, 0);
    peakShareByYear.set(yr, totalYr > 0 ? (peakAud / totalYr) * 100 : 0);
  }

  const goldenPeakShares = [2013, 2014, 2015, 2016, 2017, 2018, 2019]
    .map((y) => peakShareByYear.get(y))
    .filter((v): v is number => v !== undefined && v > 0);
  const goldenAvgPeakShare =
    goldenPeakShares.length > 0
      ? goldenPeakShares.reduce((a, b) => a + b, 0) / goldenPeakShares.length
      : null;
  const latestYearPeakShare = yearsDesc[0] ? peakShareByYear.get(yearsDesc[0]) ?? null : null;

  const yearsDescAll = [...dataRange.years].reverse();

  return (
    <div>
      <div className="toolbar">
        <EraQuickBar
          startYear={data.startYear}
          endYear={data.endYear}
          dataRange={dataRange}
          disabled={loading}
          onSelectRange={(s, e) =>
            onChangeParams(s, e, data.compareTarget, metric, displayMode)
          }
        />

        <YearRangePicker
          startYear={data.startYear}
          endYear={data.endYear}
          dataRange={dataRange}
          disabled={loading}
          onChangeRange={(s, e) =>
            onChangeParams(s, e, data.compareTarget, metric, displayMode)
          }
        />
      </div>

      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="지표 선택">
          {(
            [
              { value: "audience", label: "관객수" },
              { value: "sales", label: "매출액" },
              { value: "movie_count", label: "상영 영화 수" },
              { value: "atp", label: "평균 티켓가" },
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
            연속 추이
          </button>
          <button
            type="button"
            className={`seg-btn ${displayMode === "yoy" ? "active" : ""}`}
            onClick={() => setDisplayMode("yoy")}
          >
            동월 비교 (기준선)
          </button>
          <button
            type="button"
            className={`seg-btn ${displayMode === "origin" ? "active" : ""}`}
            onClick={() => setDisplayMode("origin")}
          >
            국적별 비중
          </button>
          <button
            type="button"
            className={`seg-btn ${displayMode === "heatmap" ? "active" : ""}`}
            onClick={() => {
              setDisplayMode("heatmap");
              if (data.startYear > dataRange.minYear || data.endYear < dataRange.maxYear) {
                onChangeParams(
                  dataRange.minYear,
                  dataRange.maxYear,
                  data.compareTarget,
                  metric,
                  "heatmap"
                );
              }
            }}
          >
            시즌성 히트맵
          </button>
        </div>
      </div>

      {displayMode === "yoy" && (
        <div className="toolbar">
          <div className="inline-control">
            <span className="control-label">기준 연도:</span>
            <select
              className="select-input"
              aria-label="동월 비교 기준 연도"
              disabled={loading}
              value={effectiveBaseYear}
              onChange={(e) => {
                const nextYr = Number(e.target.value);
                setBaseYear(nextYr);
                if (nextYr < data.startYear || nextYr > data.endYear) {
                  onChangeParams(
                    Math.min(data.startYear, nextYr),
                    Math.max(data.endYear, nextYr),
                    data.compareTarget,
                    metric,
                    "yoy"
                  );
                }
              }}
            >
              {yearsDescAll.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>

            <span className="control-label" style={{ marginLeft: 8 }}>
              비교 대상:
            </span>
            <select
              className="select-input"
              aria-label="동월 비교 대상"
              disabled={loading}
              value={data.compareTarget}
              onChange={(e) =>
                onChangeParams(data.startYear, data.endYear, e.target.value, metric, "yoy")
              }
            >
              <option value="2019">2019년 (팬데믹 전 정점)</option>
              <option value="GOLDEN_AVG">황금기(2013~2019) 월평균</option>
              <option value="PREV_YEAR">
                전년도 ({Math.max(dataRange.minYear, data.endYear - 1)}년)
              </option>
              {yearsDescAll
                .filter((y) => y !== 2019)
                .map((y) => (
                  <option key={y} value={String(y)}>
                    {y}년
                  </option>
                ))}
            </select>
          </div>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">조회 기간 총 관객수</div>
          <div className="kpi-value">{formatAudience(totalAudience)}</div>
          <div className="kpi-sub">
            {data.startYear}~{data.endYear}년 ({sortedRows.length}개월)
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">조회 기간 총 매출액</div>
          <div className="kpi-value">{formatSales(totalSales)}</div>
          <div className="kpi-sub">평균 객단가 {formatTicketPrice(avgTicketPrice)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">월평균 상영 영화 수</div>
          <div className="kpi-value">{formatMovieCount(avgMovieCount)}</div>
          <div className="kpi-sub">월별 중복 제외 기준</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">한국영화 관객 비중</div>
          <div className="kpi-value">{koreanRatio}%</div>
          <div className="kpi-sub">한국영화 {formatAudience(totalKoreanAud)}</div>
        </div>
      </div>

      <div className="panel">
        <p className="chart-hint">
          {displayMode === "timeline"
            ? isLongTimeline
              ? `${data.startYear}~${data.endYear}년(${sortedRows.length}개월) 장기 월별 ${metricLabel} 추이와 12개월 이동평균선입니다.`
              : `${data.startYear}~${data.endYear}년 월별 ${metricLabel} 추이입니다. (전월·전년 동월 증감률은 툴팁 참조)`
            : displayMode === "yoy"
              ? `1~12월 동월 기준으로 ${effectiveBaseYear}년과 ${compareLabel}의 ${metricLabel}을 비교해 성수기 변화와 회복 수준을 확인합니다.`
              : displayMode === "origin"
                ? `한국영화(대표국적='한국')와 외국영화의 월별 ${metricLabel} 비중을 확인합니다.`
                : `연도별(행) × 월별(열) ${metricLabel} 히트맵과 전통 성수기(여름 7~8월·겨울 12~1월) 관객 집중도 변화입니다.`}
        </p>

        {sortedRows.length === 0 ? (
          <div className="empty-state">해당 기간에 조회된 월별 데이터가 없습니다.</div>
        ) : displayMode === "heatmap" ? (
          <div>
            {goldenAvgPeakShare !== null && latestYearPeakShare !== null && (
              <div className="insight-banner">
                <strong>성수기 공식 변화 진단:</strong> 황금기(2013~2019) 평균 7~8·12~1월 성수기 관객
                집중도는 <strong>{goldenAvgPeakShare.toFixed(1)}%</strong>였으며,{" "}
                {yearsDesc[0]}년 성수기 비중은 <strong>{latestYearPeakShare.toFixed(1)}%</strong>(
                {formatSignedPercent(latestYearPeakShare - goldenAvgPeakShare).replace("%", "%p")})
                입니다.
              </div>
            )}
            <div className="table-wrap">
              <table className="heatmap-table">
                <thead>
                  <tr>
                    <th>연도</th>
                    {monthNumbers.map((m) => (
                      <th key={m} className={[1, 7, 8, 12].includes(m) ? "peak-col" : ""}>
                        {m}월
                      </th>
                    ))}
                    <th>성수기 비중</th>
                  </tr>
                </thead>
                <tbody>
                  {yearsDesc.map((yr) => {
                    const peakPct = peakShareByYear.get(yr) ?? 0;
                    return (
                      <tr key={yr}>
                        <td className="year-col">{yr}년</td>
                        {monthNumbers.map((m) => {
                          const row = findRow(yr, m);
                          const val = getMetricValue(row, metric);
                          const ratio =
                            heatmapMax > heatmapMin
                              ? (val - heatmapMin) / (heatmapMax - heatmapMin)
                              : 0;
                          const alpha = val > 0 ? 0.08 + Math.max(0, Math.min(1, ratio)) * 0.72 : 0;
                          const bgColor =
                            metric === "sales"
                              ? `rgba(99, 102, 241, ${alpha.toFixed(2)})`
                              : metric === "atp"
                                ? `rgba(225, 29, 72, ${alpha.toFixed(2)})`
                                : `rgba(37, 99, 235, ${alpha.toFixed(2)})`;
                          const textColor = alpha > 0.48 ? "#ffffff" : "inherit";
                          return (
                            <td
                              key={m}
                              style={{ backgroundColor: bgColor, color: textColor }}
                              title={`${yr}년 ${m}월 ${metricLabel}: ${formatByMetric(val, metric)}`}
                            >
                              {formatCompactCell(val, metric)}
                            </td>
                          );
                        })}
                        <td className="peak-summary-col">{peakPct.toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="chart-box">
            <Chart<"bar" | "line", (number | null)[], string>
              type={isLongTimeline && displayMode === "timeline" ? "line" : "bar"}
              data={chartData}
              options={options}
            />
          </div>
        )}
      </div>
    </div>
  );
}
