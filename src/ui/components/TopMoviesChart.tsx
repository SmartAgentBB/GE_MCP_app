import { useState, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Bar } from "react-chartjs-2";
import {
  DEFAULT_DATA_RANGE,
  type CountryFilterOption,
  type DataYearRange,
  type SheetExportSpec,
  type TopMetricOption,
  type TopMoviesPayload,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatCount,
  formatSales,
  formatSalesAxis,
} from "../utils/format";
import { buildTopMoviesSheetSpec } from "../utils/sheetExport";
import { SingleScopePicker } from "./PeriodControls";

interface TopMoviesChartProps {
  data: TopMoviesPayload;
  dataRange?: DataYearRange;
  loading: boolean;
  onChangeParams: (
    scope: string,
    metric: TopMetricOption,
    countryFilter: CountryFilterOption
  ) => void;
  onSelectMovie: (movieToken: string) => void;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
}

export function TopMoviesChart({
  data,
  dataRange = DEFAULT_DATA_RANGE,
  loading,
  onChangeParams,
  onSelectMovie,
  exportBuilderRef,
}: TopMoviesChartProps) {
  const [showTable, setShowTable] = useState(true);
  const isAudience = data.metric === "audience";

  if (exportBuilderRef) {
    exportBuilderRef.current = () => buildTopMoviesSheetSpec(data);
  }

  const chartData: ChartData<"bar", number[], string> = {
    labels: data.rows.map((r, i) => `${i + 1}. ${r.display_name}`),
    datasets: [
      {
        label: `${data.scopeLabel} ${isAudience ? "관객수" : "매출액"}`,
        data: data.rows.map((r) => (isAudience ? r.year_audience : r.year_sales)),
        backgroundColor: data.rows.map((r) =>
          r.year_audience >= 10_000_000
            ? "rgba(225, 29, 72, 0.85)"
            : isAudience
              ? "rgba(16, 185, 129, 0.8)"
              : "rgba(99, 102, 241, 0.8)"
        ),
        hoverBackgroundColor: data.rows.map((r) =>
          r.year_audience >= 10_000_000
            ? "rgba(190, 18, 60, 0.96)"
            : isAudience
              ? "rgba(5, 150, 105, 0.95)"
              : "rgba(79, 70, 229, 0.95)"
        ),
        borderRadius: 4,
      },
    ],
  };

  const options: ChartOptions<"bar"> = {
    indexAxis: "y",
    responsive: true,
    maintainAspectRatio: false,
    onClick: (_event, elements) => {
      if (elements.length > 0 && !loading) {
        const idx = elements[0].index;
        const movie = data.rows[idx];
        if (movie) {
          const yr = movie.release_date?.slice(0, 4);
          const token = yr ? `${movie.movie_name} (${yr})` : movie.display_name;
          onSelectMovie(token);
        }
      }
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            return data.rows[idx]?.display_name ?? "";
          },
          label: (ctx) => {
            const val = Number(ctx.parsed.x ?? 0);
            return isAudience
              ? `${data.scopeLabel} 관객수: ${formatAudience(val)}`
              : `${data.scopeLabel} 매출액: ${formatSales(val)}`;
          },
          afterLabel: (ctx) => {
            const row = data.rows[ctx.dataIndex];
            if (!row) return [];
            return [
              `개봉일: ${row.release_date ?? "-"} · ${row.country ?? "-"} · ${row.distributor ?? "-"}`,
              `점유율: ${row.audience_share.toFixed(1)}% · 최대 스크린: ${formatCount(row.max_screens)}개 · 회당 ${row.audience_per_screening.toFixed(1)}명`,
              `총 누적관객수: ${formatAudience(row.cumulative_audience)}`,
              "클릭 시 개봉 주차별·드롭률 추이로 이동",
            ];
          },
        },
      },
    },
    scales: {
      x: {
        beginAtZero: true,
        ticks: {
          callback: (val) =>
            isAudience ? formatAudienceAxis(Number(val)) : formatSalesAxis(Number(val)),
        },
      },
      y: {
        ticks: { autoSkip: false },
      },
    },
  };

  const topOne = data.rows[0];

  return (
    <div>
      <div className="toolbar">
        <SingleScopePicker
          scope={data.scope}
          dataRange={dataRange}
          disabled={loading}
          onChangeScope={(nextScope) =>
            onChangeParams(nextScope, data.metric, data.countryFilter)
          }
        />
      </div>

      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="국적 필터">
          {(
            [
              { value: "ALL", label: "전체 영화" },
              { value: "KOREAN", label: "한국영화" },
              { value: "FOREIGN", label: "외국영화" },
            ] as const
          ).map((cf) => (
            <button
              key={cf.value}
              type="button"
              disabled={loading}
              className={`seg-btn ${data.countryFilter === cf.value ? "active" : ""}`}
              onClick={() => onChangeParams(data.scope, data.metric, cf.value)}
            >
              {cf.label}
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="지표 선택">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${isAudience ? "active" : ""}`}
            onClick={() => onChangeParams(data.scope, "audience", data.countryFilter)}
          >
            관객수 기준
          </button>
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${!isAudience ? "active" : ""}`}
            onClick={() => onChangeParams(data.scope, "sales", data.countryFilter)}
          >
            매출액 기준
          </button>
        </div>
      </div>

      {topOne && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">{data.scopeLabel} 1위 작품</div>
            <div className="kpi-value">{topOne.display_name}</div>
            <div className="kpi-sub">
              {topOne.distributor ?? "배급사 미상"} · 개봉 {topOne.release_date ?? "-"}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">1위 기간 관객 · 누적</div>
            <div className="kpi-value">{formatAudience(topOne.year_audience)}</div>
            <div className="kpi-sub">
              매출 {formatSales(topOne.year_sales)} · 총 누적{" "}
              {formatAudience(topOne.cumulative_audience)}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Top 10 관객 독식률</div>
            <div className="kpi-value">{data.top10Share.toFixed(1)}%</div>
            <div className="kpi-sub">전체 시장 {formatAudience(data.marketAudience)} 중 상위 10편</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">100만 돌파 / 천만 흥행</div>
            <div className="kpi-value">{formatCount(data.over1mCount)}편</div>
            <div className="kpi-sub">천만(1,000만+) 돌파 {formatCount(data.over10mCount)}편</div>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-head-row">
          <p className="chart-hint" style={{ margin: 0 }}>
            붉은 막대는 기간 내 <strong>1,000만 관객 이상</strong> 돌파작입니다. 막대를 클릭하면{" "}
            <strong>주간 관객 추이 & 2주차 드롭률</strong> 화면으로 이동합니다.
          </p>
          <button
            type="button"
            className="seg-btn active"
            onClick={() => setShowTable((prev) => !prev)}
          >
            {showTable ? "상세 표 접기" : "상세 표 펼치기"}
          </button>
        </div>

        {data.rows.length === 0 ? (
          <div className="empty-state">조회된 Top 20 영화 데이터가 없습니다.</div>
        ) : (
          <>
            <div className="chart-box-tall" style={{ marginTop: 10 }}>
              <Bar data={chartData} options={options} />
            </div>

            {showTable && (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>순위</th>
                      <th>영화명</th>
                      <th>개봉일</th>
                      <th>국적</th>
                      <th>배급사</th>
                      <th>기간 관객수</th>
                      <th>점유율</th>
                      <th>최대 스크린</th>
                      <th>회당 관객</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, idx) => (
                      <tr
                        key={`${row.movie_name}-${row.release_date ?? idx}`}
                        className="clickable-row"
                        onClick={() => {
                          if (!loading) {
                            const yr = row.release_date?.slice(0, 4);
                            onSelectMovie(yr ? `${row.movie_name} (${yr})` : row.display_name);
                          }
                        }}
                      >
                        <td>{idx + 1}</td>
                        <td>
                          <strong>{row.display_name}</strong>
                        </td>
                        <td>{row.release_date ?? "-"}</td>
                        <td>{row.country ?? "-"}</td>
                        <td>{row.distributor ?? "-"}</td>
                        <td>{formatAudience(row.year_audience)}</td>
                        <td>{row.audience_share.toFixed(1)}%</td>
                        <td>{formatCount(row.max_screens)}개</td>
                        <td>{row.audience_per_screening.toFixed(1)}명</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
