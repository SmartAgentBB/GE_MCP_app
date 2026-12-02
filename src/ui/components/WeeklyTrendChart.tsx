import { useState, type FormEvent } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Line } from "react-chartjs-2";
import type { AlignModeOption, WeeklyMovieTrendPayload } from "../../types";
import { formatAudience, formatAudienceAxis } from "../utils/format";

interface WeeklyTrendChartProps {
  data: WeeklyMovieTrendPayload;
  loading: boolean;
  onUpdateQuery: (movies: string[], alignMode: AlignModeOption) => void;
}

const LINE_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed"];

export function WeeklyTrendChart({
  data,
  loading,
  onUpdateQuery,
}: WeeklyTrendChartProps) {
  const [movieInput, setMovieInput] = useState("");

  const rawWeekKeys = Array.from(new Set(data.rows.map((r) => String(r.week_key))));
  const sortedWeekKeys =
    data.alignMode === "release_week"
      ? rawWeekKeys.sort((a, b) => Number(a) - Number(b))
      : rawWeekKeys.sort((a, b) => a.localeCompare(b));

  const labels = sortedWeekKeys.map((wk) =>
    data.alignMode === "release_week" ? `개봉 ${wk}주차` : wk
  );

  const datasets: ChartData<"line", (number | null)[], string>["datasets"] = data.movies.map(
    (movie, idx) => {
      const color = LINE_COLORS[idx % LINE_COLORS.length];
      return {
        label: movie,
        data: sortedWeekKeys.map((wk) => {
          const match = data.rows.find(
            (r) => r.movie_name === movie && String(r.week_key) === wk
          );
          return match ? match.weekly_audience : null;
        }),
        borderColor: color,
        backgroundColor: color,
        borderWidth: 2.5,
        pointRadius: 3.5,
        pointHoverRadius: 5,
        tension: 0.22,
        spanGaps: true,
      };
    }
  );

  const options: ChartOptions<"line"> = {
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
            const val = ctx.parsed.y;
            if (val === null || val === undefined) {
              return `${ctx.dataset.label}: 데이터 없음`;
            }
            return `${ctx.dataset.label}: ${formatAudience(val)}`;
          },
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: (val) => formatAudienceAxis(Number(val)),
        },
      },
    },
  };

  const handleAddMovie = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = movieInput.trim();
    if (!trimmed || loading) return;
    if (data.movies.includes(trimmed) || data.movies.length >= 5) {
      setMovieInput("");
      return;
    }
    const nextMovies = [...data.movies, trimmed];
    setMovieInput("");
    onUpdateQuery(nextMovies, data.alignMode);
  };

  const handleRemoveMovie = (movieToRemove: string) => {
    if (loading || data.movies.length <= 1) return;
    const nextMovies = data.movies.filter((m) => m !== movieToRemove);
    onUpdateQuery(nextMovies, data.alignMode);
  };

  const isMaxReached = data.movies.length >= 5;

  return (
    <div>
      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="주차 정렬 기준">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.alignMode === "release_week" ? "active" : ""}`}
            onClick={() => onUpdateQuery(data.movies, "release_week")}
          >
            개봉 N주차 정렬 (0~12주)
          </button>
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.alignMode === "calendar" ? "active" : ""}`}
            onClick={() => onUpdateQuery(data.movies, "calendar")}
          >
            달력 주차 정렬
          </button>
        </div>

        <form className="movie-form" onSubmit={handleAddMovie}>
          <input
            type="text"
            className="movie-input"
            value={movieInput}
            onChange={(e) => setMovieInput(e.target.value)}
            placeholder={
              isMaxReached
                ? "최대 5편까지 비교 가능"
                : "비교할 영화명 입력 (예: 서울의 봄)"
            }
            disabled={loading || isMaxReached}
          />
          <button
            type="submit"
            className="primary-btn"
            disabled={loading || isMaxReached || !movieInput.trim()}
          >
            영화 추가 ({data.movies.length}/5)
          </button>
        </form>
      </div>

      <div className="chip-row">
        {data.movies.map((movie, idx) => (
          <span key={movie} className="movie-chip">
            <span
              className="chip-dot"
              style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }}
            />
            <span>{movie}</span>
            <button
              type="button"
              className="chip-remove"
              title={data.movies.length <= 1 ? "최소 1개 영화가 필요합니다" : `${movie} 제거`}
              disabled={loading || data.movies.length <= 1}
              onClick={() => handleRemoveMovie(movie)}
            >
              ×
            </button>
          </span>
        ))}
      </div>

      <div className="panel">
        <p className="chart-hint">
          {data.alignMode === "release_week"
            ? "개봉일 기준 0주차~12주차 주간 관객수를 동일 선상에서 비교합니다."
            : "실제 달력 기준 주간(월요일 시작)별 관객수 추이를 비교합니다."}
        </p>
        {sortedWeekKeys.length === 0 ? (
          <div className="empty-state">
            선택한 영화의 주간 집계 데이터가 없습니다. 정확한 영화명을 입력했는지 확인해 주세요.
          </div>
        ) : (
          <div className="chart-box">
            <Line data={{ labels, datasets }} options={options} />
          </div>
        )}
      </div>
    </div>
  );
}
