import { useState, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Chart } from "react-chartjs-2";
import {
  DEFAULT_DATA_RANGE,
  type DataYearRange,
  type SheetExportSpec,
  type YearlyOverviewPayload,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatMovieCount,
  formatSales,
  formatSignedPercent,
  formatTicketPrice,
  formatTicketPriceAxis,
} from "../utils/format";
import { buildYearlySheetSpec } from "../utils/sheetExport";
import { EraQuickBar, YearRangePicker } from "./PeriodControls";

interface YearlyOverviewChartProps {
  data: YearlyOverviewPayload;
  dataRange?: DataYearRange;
  loading: boolean;
  onChangeParams: (startYear: number, endYear: number, benchmarkYear: number) => void;
  onDrilldownYear: (year: number) => void;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
}

type OverviewMode = "scale" | "tiers" | "nationality";
type TierLineOverlay = "mid_count" | "top10_share";

export function YearlyOverviewChart({
  data,
  dataRange = DEFAULT_DATA_RANGE,
  loading,
  onChangeParams,
  onDrilldownYear,
  exportBuilderRef,
}: YearlyOverviewChartProps) {
  const [mode, setMode] = useState<OverviewMode>("scale");
  const [asPercent, setAsPercent] = useState(true);
  const [tierOverlay, setTierOverlay] = useState<TierLineOverlay>("mid_count");

  if (exportBuilderRef) {
    exportBuilderRef.current = () =>
      buildYearlySheetSpec(data, { mode, asPercent, tierOverlay });
  }

  const rows = [...data.rows].sort((a, b) => a.year - b.year);
  const firstRow = rows[0];
  const latestRow = rows[rows.length - 1];
  const benchmark = data.benchmarkRow;

  const audRecovery =
    latestRow && benchmark && benchmark.total_audience > 0
      ? (latestRow.total_audience / benchmark.total_audience) * 100
      : null;
  const salesRecovery =
    latestRow && benchmark && benchmark.total_sales > 0
      ? (latestRow.total_sales / benchmark.total_sales) * 100
      : null;
  const atpChangePct =
    firstRow && latestRow && firstRow.avg_ticket_price > 0
      ? ((latestRow.avg_ticket_price - firstRow.avg_ticket_price) / firstRow.avg_ticket_price) * 100
      : null;

  const totalAudienceAll = rows.reduce((s, r) => s + r.total_audience, 0);
  const totalKoreanAll = rows.reduce((s, r) => s + r.korean_audience, 0);
  const total10mCount = rows.reduce((s, r) => s + r.tier_10m_count, 0);
  const koreanShareAll =
    totalAudienceAll > 0 ? ((totalKoreanAll / totalAudienceAll) * 100).toFixed(1) : "0.0";

  const labels = rows.map((r) => `${r.year}년`);

  let chartData: ChartData<"bar" | "line", number[], string>;
  let yAxisFormatter = (v: number) => formatAudienceAxis(v);
  let y1Formatter: ((v: number) => string) | null = null;
  let isStacked = true;
  let maxY100 = false;

  if (mode === "scale") {
    isStacked = true;
    yAxisFormatter = (v) => formatAudienceAxis(v);
    y1Formatter = (v) => formatTicketPriceAxis(v);

    const datasets: ChartData<"bar" | "line", number[], string>["datasets"] = [
      {
        type: "bar",
        label: "한국영화 관객수",
        data: rows.map((r) => r.korean_audience),
        backgroundColor: "rgba(37, 99, 235, 0.82)",
        stack: "aud",
        yAxisID: "y",
        borderRadius: 2,
      },
      {
        type: "bar",
        label: "외국영화 관객수",
        data: rows.map((r) => r.total_audience - r.korean_audience),
        backgroundColor: "rgba(148, 163, 184, 0.72)",
        stack: "aud",
        yAxisID: "y",
        borderRadius: 2,
      },
      {
        type: "line",
        label: "평균 티켓가 (객단가)",
        data: rows.map((r) => r.avg_ticket_price),
        borderColor: "#e11d48",
        backgroundColor: "#e11d48",
        borderWidth: 2.5,
        pointRadius: 3.5,
        tension: 0.2,
        yAxisID: "y1",
      },
    ];

    if (benchmark && benchmark.total_audience > 0) {
      datasets.push({
        type: "line",
        label: `${data.benchmarkYear}년 기준선 (${formatAudience(benchmark.total_audience)})`,
        data: Array(rows.length).fill(benchmark.total_audience),
        borderColor: "#0f766e",
        borderWidth: 2,
        borderDash: [6, 5],
        pointRadius: 0,
        fill: false,
        yAxisID: "y",
      });
    }

    chartData = { labels, datasets };
  } else if (mode === "tiers") {
    isStacked = true;
    maxY100 = asPercent;
    yAxisFormatter = (v) => (asPercent ? `${v}%` : formatAudienceAxis(v));
    y1Formatter = (v) => (tierOverlay === "mid_count" ? `${Math.round(v)}편` : `${v}%`);

    const pct = (part: number, total: number) =>
      total > 0 ? Number(((part / total) * 100).toFixed(1)) : 0;

    chartData = {
      labels,
      datasets: [
        {
          type: "bar",
          label: "1,000만+ (초대형)",
          data: rows.map((r) =>
            asPercent ? pct(r.tier_10m_aud, r.total_audience) : r.tier_10m_aud
          ),
          backgroundColor: "rgba(225, 29, 72, 0.85)",
          stack: "tier",
          yAxisID: "y",
        },
        {
          type: "bar",
          label: "500~1,000만 (대작)",
          data: rows.map((r) =>
            asPercent ? pct(r.tier_5m_aud, r.total_audience) : r.tier_5m_aud
          ),
          backgroundColor: "rgba(245, 158, 11, 0.85)",
          stack: "tier",
          yAxisID: "y",
        },
        {
          type: "bar",
          label: "100~500만 (중박·허리)",
          data: rows.map((r) =>
            asPercent ? pct(r.tier_mid_aud, r.total_audience) : r.tier_mid_aud
          ),
          backgroundColor: "rgba(16, 185, 129, 0.85)",
          stack: "tier",
          yAxisID: "y",
        },
        {
          type: "bar",
          label: "100만 미만 (소규모)",
          data: rows.map((r) =>
            asPercent ? pct(r.tier_small_aud, r.total_audience) : r.tier_small_aud
          ),
          backgroundColor: "rgba(148, 163, 184, 0.72)",
          stack: "tier",
          yAxisID: "y",
        },
        {
          type: "line",
          label: tierOverlay === "mid_count" ? "중박(100~500만) 편수" : "Top 10 관객 독식률(%)",
          data: rows.map((r) =>
            tierOverlay === "mid_count" ? r.tier_mid_count : r.top10_share
          ),
          borderColor: "#1d4ed8",
          backgroundColor: "#1d4ed8",
          borderWidth: 2.5,
          pointRadius: 3.5,
          tension: 0.2,
          yAxisID: "y1",
        },
      ],
    };
  } else {
    isStacked = true;
    maxY100 = asPercent;
    yAxisFormatter = (v) => (asPercent ? `${v}%` : formatAudienceAxis(v));
    const pct = (part: number, total: number) =>
      total > 0 ? Number(((part / total) * 100).toFixed(1)) : 0;

    chartData = {
      labels,
      datasets: [
        {
          type: "bar",
          label: "한국",
          data: rows.map((r) =>
            asPercent ? pct(r.korean_audience, r.total_audience) : r.korean_audience
          ),
          backgroundColor: "rgba(37, 99, 235, 0.84)",
          stack: "nat",
        },
        {
          type: "bar",
          label: "미국",
          data: rows.map((r) =>
            asPercent ? pct(r.us_audience, r.total_audience) : r.us_audience
          ),
          backgroundColor: "rgba(239, 68, 68, 0.8)",
          stack: "nat",
        },
        {
          type: "bar",
          label: "일본",
          data: rows.map((r) =>
            asPercent ? pct(r.jp_audience, r.total_audience) : r.jp_audience
          ),
          backgroundColor: "rgba(245, 158, 11, 0.86)",
          stack: "nat",
        },
        {
          type: "bar",
          label: "기타 국가",
          data: rows.map((r) =>
            asPercent ? pct(r.other_audience, r.total_audience) : r.other_audience
          ),
          backgroundColor: "rgba(148, 163, 184, 0.72)",
          stack: "nat",
        },
      ],
    };
  }

  const options: ChartOptions<"bar" | "line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    onClick: (_event, elements) => {
      if (elements.length > 0 && !loading) {
        const idx = elements[0].index;
        const row = rows[idx];
        if (row) {
          onDrilldownYear(row.year);
        }
      }
    },
    plugins: {
      legend: { position: "top" },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const val = Number(ctx.parsed.y ?? 0);
            const lbl = ctx.dataset.label ?? "";
            if (lbl.includes("객단가") || lbl.includes("티켓")) {
              return `${lbl}: ${formatTicketPrice(val)}`;
            }
            if (lbl.includes("편수")) {
              return `${lbl}: ${formatMovieCount(val)}`;
            }
            if (lbl.includes("독식률") || (mode !== "scale" && asPercent)) {
              return `${lbl}: ${val.toFixed(1)}%`;
            }
            return `${lbl}: ${formatAudience(val)}`;
          },
          afterBody: (items) => {
            if (items.length === 0) return [];
            const row = rows[items[0].dataIndex];
            if (!row) return [];
            const lines = [
              `총 관객수: ${formatAudience(row.total_audience)} · 매출 ${formatSales(row.total_sales)}`,
              `천만 ${row.tier_10m_count}편 · 중박(100~500만) ${row.tier_mid_count}편 · Top10 독식 ${row.top10_share}%`,
            ];
            if (benchmark && benchmark.total_audience > 0 && row.year !== benchmark.year) {
              const rAud = ((row.total_audience / benchmark.total_audience) * 100).toFixed(1);
              const rSales = ((row.total_sales / benchmark.total_sales) * 100).toFixed(1);
              lines.push(`${benchmark.year} 대비 회복률: 관객 ${rAud}% / 매출 ${rSales}%`);
            }
            lines.push("클릭 시 해당 연도 Top 20으로 이동");
            return lines;
          },
        },
      },
    },
    scales: {
      x: { stacked: isStacked },
      y: {
        type: "linear",
        position: "left",
        stacked: isStacked,
        beginAtZero: true,
        max: maxY100 ? 100 : undefined,
        ticks: {
          callback: (val) => yAxisFormatter(Number(val)),
        },
      },
      ...(y1Formatter
        ? {
            y1: {
              type: "linear" as const,
              position: "right" as const,
              beginAtZero: true,
              max: mode === "tiers" && tierOverlay === "top10_share" ? 100 : undefined,
              grid: { drawOnChartArea: false },
              ticks: {
                callback: (val: string | number) => y1Formatter!(Number(val)),
              },
            },
          }
        : {}),
    },
  };

  const benchmarkYearsDesc = [...dataRange.years].reverse();

  return (
    <div>
      <div className="toolbar">
        <EraQuickBar
          startYear={data.startYear}
          endYear={data.endYear}
          dataRange={dataRange}
          disabled={loading}
          onSelectRange={(s, e) => onChangeParams(s, e, data.benchmarkYear)}
        />

        <YearRangePicker
          startYear={data.startYear}
          endYear={data.endYear}
          dataRange={dataRange}
          disabled={loading}
          onChangeRange={(s, e) => onChangeParams(s, e, data.benchmarkYear)}
        />

        <div className="inline-control">
          <span className="control-label">기준 연도:</span>
          <select
            className="select-input"
            aria-label="회복률 기준 연도"
            disabled={loading}
            value={data.benchmarkYear}
            onChange={(e) => onChangeParams(data.startYear, data.endYear, Number(e.target.value))}
          >
            {benchmarkYearsDesc.map((y) => (
              <option key={y} value={y}>
                {y}년 {y === 2019 ? "(정점)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="결산 차트 모드">
          <button
            type="button"
            className={`seg-btn ${mode === "scale" ? "active" : ""}`}
            onClick={() => setMode("scale")}
          >
            시장 규모 & 객단가 착시
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === "tiers" ? "active" : ""}`}
            onClick={() => setMode("tiers")}
          >
            흥행 양극화 · 중박 실종
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === "nationality" ? "active" : ""}`}
            onClick={() => setMode("nationality")}
          >
            국적별 판도 변화
          </button>
        </div>

        {mode !== "scale" && (
          <div className="controls-inline-group">
            <div className="btn-group" role="group" aria-label="비중/절대치 전환">
              <button
                type="button"
                className={`seg-btn ${asPercent ? "active" : ""}`}
                onClick={() => setAsPercent(true)}
              >
                비중(%)
              </button>
              <button
                type="button"
                className={`seg-btn ${!asPercent ? "active" : ""}`}
                onClick={() => setAsPercent(false)}
              >
                관객수(명)
              </button>
            </div>

            {mode === "tiers" && (
              <div className="btn-group" role="group" aria-label="보조 추이선">
                <button
                  type="button"
                  className={`seg-btn ${tierOverlay === "mid_count" ? "active" : ""}`}
                  onClick={() => setTierOverlay("mid_count")}
                >
                  선: 중박 편수
                </button>
                <button
                  type="button"
                  className={`seg-btn ${tierOverlay === "top10_share" ? "active" : ""}`}
                  onClick={() => setTierOverlay("top10_share")}
                >
                  선: Top10 독식률
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            {data.benchmarkYear}년 대비 {latestRow?.year ?? data.endYear}년 회복률
          </div>
          <div className="kpi-value">
            {audRecovery !== null ? `관객 ${audRecovery.toFixed(1)}%` : "-"}
          </div>
          <div className="kpi-sub">
            {salesRecovery !== null
              ? `매출 회복 ${salesRecovery.toFixed(1)}% (객단가 착시 ${formatSignedPercent(salesRecovery - (audRecovery ?? 0))})`
              : "기준 연도 데이터 없음"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">평균 티켓가(객단가) 변화</div>
          <div className="kpi-value">
            {latestRow ? formatTicketPrice(latestRow.avg_ticket_price) : "-"}
          </div>
          <div className="kpi-sub">
            {firstRow && atpChangePct !== null
              ? `${firstRow.year}년(${formatTicketPrice(firstRow.avg_ticket_price)}) 대비 ${formatSignedPercent(atpChangePct)}`
              : "박스오피스 매출 ÷ 관객"}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">중박(100~500만) · Top10 독식</div>
          <div className="kpi-value">
            {latestRow ? `${latestRow.tier_mid_count}편` : "-"}
          </div>
          <div className="kpi-sub">
            {benchmark
              ? `${benchmark.year}년 ${benchmark.tier_mid_count}편 · 최신 Top10 독식 ${latestRow?.top10_share ?? 0}%`
              : `최신 Top10 독식률 ${latestRow?.top10_share ?? 0}%`}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">한국영화 점유율 · 천만 배출</div>
          <div className="kpi-value">{koreanShareAll}%</div>
          <div className="kpi-sub">
            기간 누적 천만 흥행 {total10mCount}건 · 총 {formatAudience(totalAudienceAll)}
          </div>
        </div>
      </div>

      <div className="panel">
        <p className="chart-hint">
          {mode === "scale"
            ? `연도별 한국·외국영화 관객수(막대)와 평균 관람요금 상승세(빨간선), ${data.benchmarkYear}년 기준선을 함께 봅니다. 막대 클릭 시 해당 연도 Top 20으로 이동합니다.`
            : mode === "tiers"
              ? "흥행 체급별 관객 분포와 100~500만 '허리(중박)' 영화 편수·상위 10편 독식률 변화를 통해 양극화 흐름을 진단합니다."
              : "한국·미국·일본·기타 국적별 관객 판도 변화(최근 일본 애니메이션 약진 등)를 비교합니다."}
        </p>

        {rows.length === 0 ? (
          <div className="empty-state">해당 기간에 조회된 연도별 데이터가 없습니다.</div>
        ) : (
          <div className="chart-box">
            <Chart<"bar" | "line", number[], string> type="bar" data={chartData} options={options} />
          </div>
        )}
      </div>
    </div>
  );
}
