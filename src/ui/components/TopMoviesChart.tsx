import type { ChartData, ChartOptions } from "chart.js";
import { Bar } from "react-chartjs-2";
import type { TopMetricOption, TopMoviesPayload, YearOption } from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatSales,
  formatSalesAxis,
} from "../utils/format";

interface TopMoviesChartProps {
  data: TopMoviesPayload;
  loading: boolean;
  onChangeParams: (year: YearOption, metric: TopMetricOption) => void;
  onSelectMovie: (movieName: string) => void;
}

export function TopMoviesChart({
  data,
  loading,
  onChangeParams,
  onSelectMovie,
}: TopMoviesChartProps) {
  const isAudience = data.metric === "audience";

  const chartData: ChartData<"bar", number[], string> = {
    labels: data.rows.map((r, i) => `${i + 1}. ${r.movie_name}`),
    datasets: [
      {
        label: `${data.year}년 ${isAudience ? "관객수" : "매출액"}`,
        data: data.rows.map((r) => (isAudience ? r.year_audience : r.year_sales)),
        backgroundColor: isAudience ? "rgba(16, 185, 129, 0.8)" : "rgba(99, 102, 241, 0.8)",
        hoverBackgroundColor: isAudience ? "rgba(5, 150, 105, 0.95)" : "rgba(79, 70, 229, 0.95)",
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
          onSelectMovie(movie.movie_name);
        }
      }
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        callbacks: {
          title: (items) => {
            const idx = items[0]?.dataIndex ?? 0;
            return data.rows[idx]?.movie_name ?? "";
          },
          label: (ctx) => {
            const val = Number(ctx.parsed.x ?? 0);
            return isAudience
              ? `${data.year}년 관객수: ${formatAudience(val)}`
              : `${data.year}년 매출액: ${formatSales(val)}`;
          },
          afterLabel: (ctx) => {
            const row = data.rows[ctx.dataIndex];
            if (!row) return [];
            return [
              `개봉일: ${row.release_date ?? "-"}`,
              `배급사: ${row.distributor ?? "-"}`,
              `총 누적관객수: ${formatAudience(row.cumulative_audience)}`,
              "클릭 시 개봉 주차별 추이로 이동",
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
        ticks: {
          autoSkip: false,
        },
      },
    },
  };

  const topOne = data.rows[0];

  return (
    <div>
      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="연도 선택">
          {(["2024", "2025"] as const).map((yr) => (
            <button
              key={yr}
              type="button"
              disabled={loading}
              className={`seg-btn ${data.year === yr ? "active" : ""}`}
              onClick={() => onChangeParams(yr, data.metric)}
            >
              {yr}년
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="지표 선택">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${isAudience ? "active" : ""}`}
            onClick={() => onChangeParams(data.year, "audience")}
          >
            관객수 기준
          </button>
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${!isAudience ? "active" : ""}`}
            onClick={() => onChangeParams(data.year, "sales")}
          >
            매출액 기준
          </button>
        </div>
      </div>

      {topOne && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">{data.year}년 1위 작품</div>
            <div className="kpi-value">{topOne.movie_name}</div>
            <div className="kpi-sub">
              {topOne.distributor ?? "배급사 미상"} · 개봉 {topOne.release_date ?? "-"}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">1위 당해 관객수</div>
            <div className="kpi-value">{formatAudience(topOne.year_audience)}</div>
            <div className="kpi-sub">총 누적 {formatAudience(topOne.cumulative_audience)}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">1위 당해 매출액</div>
            <div className="kpi-value">{formatSales(topOne.year_sales)}</div>
            <div className="kpi-sub">{topOne.country ?? "-"}</div>
          </div>
        </div>
      )}

      <div className="panel">
        <p className="chart-hint">
          막대를 클릭하면 해당 영화의 <strong>개봉 주차별 주간 관객수 추이</strong> 화면으로 자동
          드릴다운합니다.
        </p>
        {data.rows.length === 0 ? (
          <div className="empty-state">조회된 Top 20 영화 데이터가 없습니다.</div>
        ) : (
          <div className="chart-box-tall">
            <Bar data={chartData} options={options} />
          </div>
        )}
      </div>
    </div>
  );
}
