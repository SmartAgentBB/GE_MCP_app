import { useState } from "react";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import type {
  AlignModeOption,
  BoxofficePayload,
  MonthlyMetricOption,
  MonthlyYearOption,
  ShareGroupByOption,
  TopMetricOption,
  YearOption,
} from "../types";
import { CUSTOM_PRESETS, CustomChart, type CustomPreset } from "./components/CustomChart";
import { DistributorShareChart } from "./components/DistributorShareChart";
import { MonthlyChart } from "./components/MonthlyChart";
import { TopMoviesChart } from "./components/TopMoviesChart";
import { WeeklyTrendChart } from "./components/WeeklyTrendChart";

const DEFAULT_WEEKLY_MOVIES = ["파묘", "범죄도시4"];

function extractToolErrorText(result: { content?: Array<{ type: string; text?: string }> }): string {
  const textBlock = result.content?.find((item) => item.type === "text" && item.text);
  return textBlock?.text ?? "도구 실행 중 오류가 발생했습니다.";
}

export default function App() {
  const [data, setData] = useState<BoxofficePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [lastMovies, setLastMovies] = useState<string[]>(DEFAULT_WEEKLY_MOVIES);

  const { app, error } = useApp({
    appInfo: { name: "boxoffice-dashboard", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolinput = () => {
        setLoading(true);
        setToolError(null);
      };

      createdApp.ontoolresult = (result) => {
        setLoading(false);
        if (result.isError) {
          setToolError(extractToolErrorText(result));
          return;
        }
        if (result.structuredContent) {
          const payload = result.structuredContent as unknown as BoxofficePayload;
          setData(payload);
          setToolError(null);
          if (payload.view === "weekly" && payload.movies.length > 0) {
            setLastMovies(payload.movies);
          }
        }
      };

      createdApp.ontoolcancelled = () => {
        setLoading(false);
      };
    },
  });

  useHostStyles(app, app?.getHostContext());

  const callTool = async (name: string, args: Record<string, unknown>) => {
    if (!app) return;
    setLoading(true);
    setToolError(null);
    try {
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        setToolError(extractToolErrorText(res));
        return;
      }
      if (res.structuredContent) {
        const payload = res.structuredContent as unknown as BoxofficePayload;
        setData(payload);
        if (payload.view === "weekly" && payload.movies.length > 0) {
          setLastMovies(payload.movies);
        }
      }
    } catch (err) {
      setToolError(err instanceof Error ? err.message : "MCP 서버 호출에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  };

  if (error) {
    return (
      <div className="dashboard">
        <div className="status-banner status-error">호스트 연결 오류: {error.message}</div>
      </div>
    );
  }

  const activeView = data?.view;

  return (
    <div className="dashboard">
      <header className="header">
        <div className="title-block">
          <h1>한국 일일 박스오피스 대시보드 (2024~2025)</h1>
          <p>Gemini Enterprise · BigQuery MCP App</p>
        </div>
        {loading && <span className="status-loading">BigQuery 조회 중...</span>}
      </header>

      <nav className="nav-tabs" aria-label="대시보드 뷰 전환">
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "monthly" ? "active" : ""}`}
          onClick={() => callTool("get_monthly_boxoffice", { year: "ALL", metric: "audience" })}
        >
          월별 추이
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "top20" ? "active" : ""}`}
          onClick={() => callTool("get_top_movies", { year: "2024", metric: "audience" })}
        >
          흥행 Top 20
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "weekly" ? "active" : ""}`}
          onClick={() =>
            callTool("get_weekly_movie_trend", {
              movies: lastMovies,
              alignMode: "release_week",
            })
          }
        >
          주간 관객 추이
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "share" ? "active" : ""}`}
          onClick={() =>
            callTool("get_distributor_share", { year: "2024", groupBy: "distributor" })
          }
        >
          배급사·장르 점유율
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "custom" ? "active" : ""}`}
          onClick={() => callTool("analyze_custom_boxoffice", CUSTOM_PRESETS[0].args)}
        >
          자유 분석 (맞춤 차트)
        </button>
      </nav>

      {toolError && <div className="status-banner status-error">{toolError}</div>}

      {!data ? (
        <div className="panel">
          <div className="empty-state">
            {loading
              ? "박스오피스 데이터를 불러오는 중입니다..."
              : "상단 탭을 선택하거나 프롬프트로 박스오피스 데이터를 조회해 주세요."}
          </div>
        </div>
      ) : (
        <>
          {data.view === "monthly" && (
            <MonthlyChart
              data={data}
              loading={loading}
              onChangeYear={(year: MonthlyYearOption, metric: MonthlyMetricOption) =>
                callTool("get_monthly_boxoffice", { year, metric })
              }
            />
          )}

          {data.view === "top20" && (
            <TopMoviesChart
              data={data}
              loading={loading}
              onChangeParams={(year: YearOption, metric: TopMetricOption) =>
                callTool("get_top_movies", { year, metric })
              }
              onSelectMovie={(movieName: string) =>
                callTool("get_weekly_movie_trend", {
                  movies: [movieName],
                  alignMode: "release_week",
                })
              }
            />
          )}

          {data.view === "weekly" && (
            <WeeklyTrendChart
              data={data}
              loading={loading}
              onUpdateQuery={(movies: string[], alignMode: AlignModeOption) =>
                callTool("get_weekly_movie_trend", { movies, alignMode })
              }
            />
          )}

          {data.view === "share" && (
            <DistributorShareChart
              data={data}
              loading={loading}
              onChangeParams={(year: YearOption, groupBy: ShareGroupByOption) =>
                callTool("get_distributor_share", { year, groupBy })
              }
            />
          )}

          {data.view === "custom" && (
            <CustomChart
              data={data}
              loading={loading}
              onRunPreset={(args: CustomPreset["args"]) =>
                callTool("analyze_custom_boxoffice", args)
              }
            />
          )}
        </>
      )}
    </div>
  );
}
