import { useState, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart, Doughnut } from "react-chartjs-2";
import {
  DEFAULT_DATA_RANGE,
  type DataYearRange,
  type DistributorSharePayload,
  type ShareGroupByOption,
  type ShareViewMode,
  type SheetExportSpec,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatCount,
  formatMovieCount,
  formatPercentPoint,
  formatSales,
  formatTicketPrice,
} from "../utils/format";
import { buildShareSheetSpec } from "../utils/sheetExport";
import { EraQuickBar, SingleScopePicker, YearRangePicker } from "./PeriodControls";

interface DistributorShareChartProps {
  data: DistributorSharePayload;
  dataRange?: DataYearRange;
  loading: boolean;
  onChangeParams: (params: {
    mode: ShareViewMode;
    scope: string;
    startYear: number;
    endYear: number;
    groupBy: ShareGroupByOption;
  }) => void;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
}

const SLICE_COLORS = [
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

const GROUP_LABELS: Record<ShareGroupByOption, string> = {
  distributor: "배급사",
  genre: "장르",
  country: "대표국적",
  rating: "관람등급",
};

export function DistributorShareChart({
  data,
  dataRange = DEFAULT_DATA_RANGE,
  loading,
  onChangeParams,
  exportBuilderRef,
}: DistributorShareChartProps) {
  const [trendMetric, setTrendMetric] = useState<"share" | "audience">("share");
  const groupLabel = GROUP_LABELS[data.groupBy];
  const shortRange = `${String(dataRange.minYear).slice(-2)}~${String(dataRange.maxYear).slice(-2)}`;

  if (exportBuilderRef) {
    exportBuilderRef.current = () => buildShareSheetSpec(data, { trendMetric });
  }

  const doughnutData: ChartData<"doughnut", number[], string> = {
    labels: data.rows.map((r) => r.name),
    datasets: [
      {
        label: `${groupLabel}별 관객수`,
        data: data.rows.map((r) => r.total_audience),
        backgroundColor: data.rows.map((_, idx) => SLICE_COLORS[idx % SLICE_COLORS.length]),
        borderWidth: 1,
      },
    ],
  };

  const doughnutOptions: ChartOptions<"doughnut"> = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "56%",
    plugins: {
      legend: {
        position: "bottom",
        labels: { boxWidth: 11, font: { size: 11 } },
      },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const row = data.rows[ctx.dataIndex];
            if (!row) return "";
            return `${row.name}: ${formatAudience(row.total_audience)} (관객 ${row.audience_share}% / 상영 ${row.screening_share}%)`;
          },
        },
      },
    },
  };

  const trendSeries = data.trendSeries ?? [];
  const trendRows = data.trendRows ?? [];
  const trendLabels = trendRows.map((r) => `${r.year}년`);

  const trendChartData: ChartData<"bar" | "line", number[], string> = {
    labels: trendLabels,
    datasets: trendSeries.map((seriesName, idx) => {
      const color = SLICE_COLORS[idx % SLICE_COLORS.length];
      const isLine = trendMetric === "audience";
      return {
        type: isLine ? "line" : "bar",
        label: seriesName,
        data: trendRows.map((r) =>
          trendMetric === "share"
            ? r.shares[seriesName] ?? 0
            : r.audiences[seriesName] ?? 0
        ),
        backgroundColor: color,
        borderColor: color,
        borderWidth: isLine ? 2.2 : 0,
        pointRadius: isLine ? 3 : 0,
        tension: 0.2,
        stack: isLine ? undefined : "share",
      };
    }),
  };

  const trendOptions: ChartOptions<"bar" | "line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        position: "top",
        labels: { boxWidth: 11, font: { size: 11 } },
      },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const val = Number(ctx.parsed.y ?? 0);
            return trendMetric === "share"
              ? `${ctx.dataset.label}: ${val.toFixed(1)}%`
              : `${ctx.dataset.label}: ${formatAudience(val)}`;
          },
        },
      },
    },
    scales: {
      x: { stacked: trendMetric === "share" },
      y: {
        stacked: trendMetric === "share",
        beginAtZero: true,
        max: trendMetric === "share" ? 100 : undefined,
        ticks: {
          callback: (val) =>
            trendMetric === "share" ? `${val}%` : formatAudienceAxis(Number(val)),
        },
      },
    },
  };

  const avgTicketPrice =
    data.totalAudience > 0 ? Math.round(data.totalSales / data.totalAudience) : 0;

  return (
    <div>
      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="보기 모드">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.mode === "snapshot" ? "active" : ""}`}
            onClick={() =>
              onChangeParams({
                mode: "snapshot",
                scope: data.scope.includes("-") ? String(data.endYear) : data.scope,
                startYear: data.startYear,
                endYear: data.endYear,
                groupBy: data.groupBy,
              })
            }
          >
            기간 스냅샷 (도넛 · 효율)
          </button>
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.mode === "trend" ? "active" : ""}`}
            onClick={() => {
              const isSingleYearScope = data.startYear === data.endYear;
              onChangeParams({
                mode: "trend",
                scope: data.scope,
                startYear: isSingleYearScope ? dataRange.minYear : data.startYear,
                endYear: isSingleYearScope ? dataRange.maxYear : data.endYear,
                groupBy: data.groupBy,
              });
            }}
          >
            다년도 점유율 추이 ({shortRange})
          </button>
        </div>

        <div className="btn-group" role="group" aria-label="집계 기준">
          {(
            [
              { value: "distributor", label: "배급사별" },
              { value: "genre", label: "장르별" },
              { value: "country", label: "대표국적별" },
              { value: "rating", label: "관람등급별" },
            ] as const
          ).map((g) => (
            <button
              key={g.value}
              type="button"
              disabled={loading}
              className={`seg-btn ${data.groupBy === g.value ? "active" : ""}`}
              onClick={() =>
                onChangeParams({
                  mode: data.mode,
                  scope: data.scope,
                  startYear: data.startYear,
                  endYear: data.endYear,
                  groupBy: g.value,
                })
              }
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="toolbar">
        {data.mode === "snapshot" ? (
          <SingleScopePicker
            scope={data.scope}
            dataRange={dataRange}
            disabled={loading}
            onChangeScope={(nextScope) =>
              onChangeParams({
                mode: "snapshot",
                scope: nextScope,
                startYear: data.startYear,
                endYear: data.endYear,
                groupBy: data.groupBy,
              })
            }
          />
        ) : (
          <>
            <EraQuickBar
              startYear={data.startYear}
              endYear={data.endYear}
              dataRange={dataRange}
              disabled={loading}
              onSelectRange={(s, e) =>
                onChangeParams({
                  mode: "trend",
                  scope: `${s}-${e}`,
                  startYear: s,
                  endYear: e,
                  groupBy: data.groupBy,
                })
              }
            />
            <YearRangePicker
              startYear={data.startYear}
              endYear={data.endYear}
              dataRange={dataRange}
              disabled={loading}
              onChangeRange={(s, e) =>
                onChangeParams({
                  mode: "trend",
                  scope: `${s}-${e}`,
                  startYear: s,
                  endYear: e,
                  groupBy: data.groupBy,
                })
              }
            />
            <div className="btn-group" role="group" aria-label="추이 지표">
              <button
                type="button"
                className={`seg-btn ${trendMetric === "share" ? "active" : ""}`}
                onClick={() => setTrendMetric("share")}
              >
                점유율(%) 누적
              </button>
              <button
                type="button"
                className={`seg-btn ${trendMetric === "audience" ? "active" : ""}`}
                onClick={() => setTrendMetric("audience")}
              >
                관객수(명) 추이
              </button>
            </div>
          </>
        )}
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{data.scopeLabel} 전체 관객수</div>
          <div className="kpi-value">{formatAudience(data.totalAudience)}</div>
          <div className="kpi-sub">총 상영 {formatCount(data.totalScreenings)}회</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{data.scopeLabel} 전체 매출액</div>
          <div className="kpi-value">{formatSales(data.totalSales)}</div>
          <div className="kpi-sub">평균 객단가 {formatTicketPrice(avgTicketPrice)}</div>
        </div>
        {data.rows[0] && (
          <div className="kpi-card">
            <div className="kpi-label">점유율 1위 {groupLabel}</div>
            <div className="kpi-value">{data.rows[0].name}</div>
            <div className="kpi-sub">
              관객 {data.rows[0].audience_share}% · 상영 {data.rows[0].screening_share}% (효율{" "}
              {formatPercentPoint(data.rows[0].efficiency_gap)})
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <p className="chart-hint">
          {data.mode === "snapshot"
            ? `${data.scopeLabel} ${groupLabel}별 점유율(상위 10 + 기타)입니다. '효율 격차(관객% - 상영%)'가 양수(+)면 상영 비중 대비 관객을 알차게 모은 것이고, 음수(-)면 스크린 편중 대비 효율이 낮음을 뜻합니다.`
            : `${data.startYear}~${data.endYear}년 상위 7개 ${groupLabel} + 기타의 연도별 점유율 지각변동입니다.`}
        </p>

        {data.rows.length === 0 ? (
          <div className="empty-state">해당 기간의 집계 데이터가 없습니다.</div>
        ) : data.mode === "trend" ? (
          <div>
            <div className="chart-box">
              <Chart<"bar" | "line", number[], string>
                type={trendMetric === "audience" ? "line" : "bar"}
                data={trendChartData}
                options={trendOptions}
              />
            </div>

            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{groupLabel} (기간 누적)</th>
                    <th>편수</th>
                    <th>관객수</th>
                    <th>관객 점유</th>
                    <th>상영 점유</th>
                    <th>효율 격차</th>
                    <th>회당 관객</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => {
                    const perScreening =
                      row.total_screenings > 0
                        ? (row.total_audience / row.total_screenings).toFixed(1)
                        : "0.0";
                    return (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>{formatMovieCount(row.movie_count)}</td>
                        <td>{formatAudience(row.total_audience)}</td>
                        <td>{row.audience_share.toFixed(1)}%</td>
                        <td>{row.screening_share.toFixed(1)}%</td>
                        <td
                          className={
                            row.efficiency_gap >= 0 ? "text-positive" : "text-negative"
                          }
                        >
                          {formatPercentPoint(row.efficiency_gap)}
                        </td>
                        <td>{perScreening}명</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="share-layout">
            <div className="doughnut-box">
              <Doughnut data={doughnutData} options={doughnutOptions} />
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{groupLabel}</th>
                    <th>편수</th>
                    <th>관객수</th>
                    <th>관객 점유</th>
                    <th>상영 점유</th>
                    <th>효율 격차</th>
                    <th>회당 관객</th>
                    <th>객단가</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => {
                    const perScreening =
                      row.total_screenings > 0
                        ? (row.total_audience / row.total_screenings).toFixed(1)
                        : "0.0";
                    return (
                      <tr key={row.name}>
                        <td>{row.name}</td>
                        <td>{formatMovieCount(row.movie_count)}</td>
                        <td>{formatAudience(row.total_audience)}</td>
                        <td>{row.audience_share.toFixed(1)}%</td>
                        <td>{row.screening_share.toFixed(1)}%</td>
                        <td
                          className={
                            row.efficiency_gap >= 0 ? "text-positive" : "text-negative"
                          }
                        >
                          {formatPercentPoint(row.efficiency_gap)}
                        </td>
                        <td>{perScreening}명</td>
                        <td>{formatTicketPrice(row.avg_ticket_price)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
