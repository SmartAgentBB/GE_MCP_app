import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import type { ChartData, ChartOptions } from "chart.js";
import { Line } from "react-chartjs-2";
import type {
  AlignModeOption,
  MovieSearchCandidate,
  SheetExportSpec,
  WeeklyMovieTrendPayload,
} from "../../types";
import {
  formatAudience,
  formatAudienceAxis,
  formatCount,
  formatSignedPercent,
} from "../utils/format";
import { buildWeeklySheetSpec } from "../utils/sheetExport";

interface WeeklyTrendChartProps {
  data: WeeklyMovieTrendPayload;
  loading: boolean;
  onUpdateQuery: (movies: string[], alignMode: AlignModeOption) => void;
  onSearchMovies: (query: string) => Promise<MovieSearchCandidate[]>;
  exportBuilderRef?: MutableRefObject<(() => SheetExportSpec) | null>;
}

type WeeklyMetricMode = "weekly_audience" | "run_cumulative_audience" | "weekly_screenings";

const LINE_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed"];

const WEEKLY_PRESETS: Array<{ id: string; label: string; movies: string[] }> = [
  {
    id: "mega-hits",
    label: "역대 천만 화력전",
    movies: ["명량", "극한직업", "기생충", "서울의 봄", "파묘"],
  },
  {
    id: "reverse-run",
    label: "입소문·역주행 신화",
    movies: ["알라딘", "엘리멘탈", "서울의 봄", "보헤미안 랩소디"],
  },
  {
    id: "tentpole-2425",
    label: "2024~2025 흥행작",
    movies: ["파묘", "범죄도시4", "인사이드 아웃 2", "베테랑2", "하얼빈"],
  },
  {
    id: "pandemic-vs",
    label: "팬데믹 전·중·후 대결",
    movies: ["어벤져스: 엔드게임", "범죄도시2", "스즈메의 문단속", "파묘"],
  },
];

export function WeeklyTrendChart({
  data,
  loading,
  onUpdateQuery,
  onSearchMovies,
  exportBuilderRef,
}: WeeklyTrendChartProps) {
  const [movieInput, setMovieInput] = useState("");
  const [yMetric, setYMetric] = useState<WeeklyMetricMode>("weekly_audience");
  const [candidates, setCandidates] = useState<MovieSearchCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  if (exportBuilderRef) {
    exportBuilderRef.current = () => buildWeeklySheetSpec(data, { yMetric });
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = movieInput.trim();
    if (!trimmed || data.movies.length >= 5) {
      setCandidates([]);
      setShowDropdown(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const list = await onSearchMovies(trimmed);
        if (!cancelled) {
          setCandidates(list);
          setShowDropdown(list.length > 0);
        }
      } catch {
        if (!cancelled) {
          setCandidates([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [movieInput, data.movies.length, onSearchMovies]);

  const rawWeekKeys = Array.from(new Set(data.rows.map((r) => String(r.week_key))));
  const sortedWeekKeys =
    data.alignMode === "release_week"
      ? rawWeekKeys.sort((a, b) => Number(a) - Number(b))
      : rawWeekKeys.sort((a, b) => a.localeCompare(b));

  const labels = sortedWeekKeys.map((wk) =>
    data.alignMode === "release_week" ? `개봉 ${Number(wk) + 1}주차` : wk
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
          if (!match) return null;
          if (yMetric === "run_cumulative_audience") return match.run_cumulative_audience;
          if (yMetric === "weekly_screenings") return match.weekly_screenings;
          return match.weekly_audience;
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
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { position: "top" },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const val = ctx.parsed.y;
            if (val === null || val === undefined) {
              return `${ctx.dataset.label}: 데이터 없음`;
            }
            if (yMetric === "weekly_screenings") {
              return `${ctx.dataset.label}: ${formatCount(val)}회 상영`;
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
          callback: (val) =>
            yMetric === "weekly_screenings"
              ? `${formatCount(Number(val))}회`
              : formatAudienceAxis(Number(val)),
        },
      },
    },
  };

  const addMovieToken = (token: string) => {
    const trimmed = token.trim();
    if (!trimmed || loading) return;
    if (data.movies.includes(trimmed) || data.movies.length >= 5) {
      setMovieInput("");
      setShowDropdown(false);
      return;
    }
    const nextMovies = [...data.movies, trimmed];
    setMovieInput("");
    setCandidates([]);
    setShowDropdown(false);
    onUpdateQuery(nextMovies, data.alignMode);
  };

  const handleAddMovie = (e: FormEvent) => {
    e.preventDefault();
    addMovieToken(movieInput);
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
        <div className="btn-group" role="group" aria-label="시대별 비교 세트">
          {WEEKLY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={loading}
              className={`seg-btn ${
                data.movies.join("|") === preset.movies.join("|") ? "active" : ""
              }`}
              onClick={() => onUpdateQuery(preset.movies, data.alignMode)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="toolbar">
        <div className="btn-group" role="group" aria-label="주차 정렬 기준">
          <button
            type="button"
            disabled={loading}
            className={`seg-btn ${data.alignMode === "release_week" ? "active" : ""}`}
            onClick={() => onUpdateQuery(data.movies, "release_week")}
          >
            개봉 1~12주차 정렬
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

        <div className="btn-group" role="group" aria-label="Y축 지표 전환">
          <button
            type="button"
            className={`seg-btn ${yMetric === "weekly_audience" ? "active" : ""}`}
            onClick={() => setYMetric("weekly_audience")}
          >
            주간 관객 (드롭률)
          </button>
          <button
            type="button"
            className={`seg-btn ${yMetric === "run_cumulative_audience" ? "active" : ""}`}
            onClick={() => setYMetric("run_cumulative_audience")}
          >
            누적 S-커브
          </button>
          <button
            type="button"
            className={`seg-btn ${yMetric === "weekly_screenings" ? "active" : ""}`}
            onClick={() => setYMetric("weekly_screenings")}
          >
            주간 상영횟수
          </button>
        </div>

        <div className="autocomplete-wrap" ref={searchWrapRef}>
          <form className="movie-form" onSubmit={handleAddMovie}>
            <input
              type="text"
              className="movie-input"
              value={movieInput}
              onFocus={() => {
                if (candidates.length > 0) setShowDropdown(true);
              }}
              onChange={(e) => setMovieInput(e.target.value)}
              placeholder={
                isMaxReached
                  ? "최대 5편까지 비교 가능"
                  : "영화 제목 검색 (예: 기생충, 알라딘)"
              }
              disabled={loading || isMaxReached}
            />
            <button
              type="submit"
              className="primary-btn"
              disabled={loading || isMaxReached || !movieInput.trim()}
            >
              추가 ({data.movies.length}/5)
            </button>
          </form>

          {showDropdown && (
            <div className="autocomplete-menu" role="listbox" aria-label="영화 검색 후보">
              {searching && <div className="autocomplete-status">검색 중...</div>}
              {candidates.map((cand) => (
                <button
                  key={`${cand.movie_name}-${cand.release_date ?? "none"}`}
                  type="button"
                  className="autocomplete-item"
                  onClick={() => addMovieToken(cand.query_token)}
                >
                  <span className="autocomplete-title">{cand.query_token}</span>
                  <span className="autocomplete-meta">
                    {cand.release_date ?? "-"} · {cand.country ?? "-"} ·{" "}
                    {formatAudience(cand.total_audience)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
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

      {data.summaries && data.summaries.length > 0 && (
        <div className="summary-cards-grid">
          {data.summaries.map((s, idx) => {
            const color = LINE_COLORS[idx % LINE_COLORS.length];
            const dropClass =
              s.drop_rate_w2 === null
                ? ""
                : s.drop_rate_w2 >= -15
                  ? "badge-positive"
                  : s.drop_rate_w2 <= -45
                    ? "badge-negative"
                    : "badge-neutral";
            return (
              <div
                key={s.movie_name}
                className="kpi-card"
                style={{ borderTop: `3px solid ${color}` }}
              >
                <div className="kpi-head-row">
                  <span className="kpi-label" style={{ marginBottom: 0 }}>
                    {s.movie_name}
                  </span>
                  {s.is_reverse_run && (
                    <span className="mini-badge badge-positive">입소문·역주행</span>
                  )}
                </div>
                <div className="kpi-value" style={{ marginTop: 4 }}>
                  {formatAudience(s.total_audience)}
                </div>
                <div className="kpi-sub">
                  {s.release_date ?? "-"} · 최대 {formatCount(s.max_screens)}스크린
                </div>
                <div className="kpi-sub" style={{ marginTop: 4 }}>
                  2주차 증감:{" "}
                  {s.drop_rate_w2 !== null ? (
                    <span className={`mini-badge ${dropClass}`}>
                      {formatSignedPercent(s.drop_rate_w2)}
                    </span>
                  ) : (
                    "-"
                  )}{" "}
                  · 피크 {s.peak_week}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="panel">
        <p className="chart-hint">
          {data.alignMode === "release_week"
            ? yMetric === "run_cumulative_audience"
              ? "개봉일 기준 7일 단위(1~12주차) 누적 관객수 S-커브를 비교해 흥행 속도를 확인합니다."
              : "개봉일 기준 7일 단위(1~12주차) 추이입니다. 1주차→2주차 낙폭(드롭률)이 작거나 2주차 이후 반등하면 입소문 역주행형입니다."
            : "실제 달력 기준 주간(월요일 시작)별 추이를 비교합니다."}
        </p>
        {sortedWeekKeys.length === 0 ? (
          <div className="empty-state">
            선택한 영화의 주간 집계 데이터가 없습니다. 검색 드롭다운에서 정확한 영화를 선택해
            주세요.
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
