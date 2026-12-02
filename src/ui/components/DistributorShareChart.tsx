import type { ChartData, ChartOptions } from "chart.js";
import { Doughnut } from "react-chartjs-2";
import type { DistributorSharePayload, ShareGroupByOption, YearOption } from "../../types";
import { formatAudience, formatCount, formatSales } from "../utils/format";

interface DistributorShareChartProps {
  data: DistributorSharePayload;
  loading: boolean;
  onChangeParams: (year: YearOption, groupBy: ShareGroupByOption) => void;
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

export function DistributorShareChart({
  data,
  loading,
  onChangeParams,
}: DistributorShareChartProps) {
  const groupLabel = data.groupBy === "distributor" ? "배급사" : "장르";

  const chartData: ChartData<"doughnut", number[], string> = {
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

  const options: ChartOptions<"doughnut"> = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "58%",
    plugins: {
      legend: {
        position: "bottom",
        labels: {
          boxWidth: 12,
          font: { size: 11 },
        },
      },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const row = data.rows[ctx.dataIndex];
            if (!row) return "";
            return `${row.name}: ${formatAudience(row.total_audience)} (${row.audience_share}%)`;
          },
        },
      },
    },
  };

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
              onClick={() => onChangeParams(yr, data.groupBy)}
            >
              {yr}년
            </button>
          ))}
        </div>

        <div className="btn-group" role="group" aria-label="집계 기준 선택">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.groupBy === "distributor" ? "active" : ""}`}
            onClick={() => onChangeParams(data.year, "distributor")}
          >
            배급사별
          </button>
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.groupBy === "genre" ? "active" : ""}`}
            onClick={() => onChangeParams(data.year, "genre")}
          >
            장르별
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">{data.year}년 전체 관객수</div>
          <div className="kpi-value">{formatAudience(data.totalAudience)}</div>
          <div className="kpi-sub">{groupLabel} 상위 10 + 기타</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">{data.year}년 전체 매출액</div>
          <div className="kpi-value">{formatSales(data.totalSales)}</div>
          <div className="kpi-sub">총 상영 {formatCount(data.totalScreenings)}회</div>
        </div>
        {data.rows[0] && (
          <div className="kpi-card">
            <div className="kpi-label">점유율 1위 {groupLabel}</div>
            <div className="kpi-value">{data.rows[0].name}</div>
            <div className="kpi-sub">
              관객 점유율 {data.rows[0].audience_share}% ({formatAudience(data.rows[0].total_audience)})
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <p className="chart-hint">
          {data.year}년 {groupLabel}별 관객수 점유율(상위 10개 + 기타)과 매출액·상영횟수 상세 현황입니다.
        </p>

        {data.rows.length === 0 ? (
          <div className="empty-state">해당 연도의 집계 데이터가 없습니다.</div>
        ) : (
          <div className="share-layout">
            <div className="doughnut-box">
              <Doughnut data={chartData} options={options} />
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{groupLabel}</th>
                    <th>관객수</th>
                    <th>점유율</th>
                    <th>매출액</th>
                    <th>상영횟수</th>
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
                        <td>{formatAudience(row.total_audience)}</td>
                        <td>{row.audience_share.toFixed(1)}%</td>
                        <td>{formatSales(row.total_sales)}</td>
                        <td>{formatCount(row.total_screenings)}회</td>
                        <td>{perScreening}명</td>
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
