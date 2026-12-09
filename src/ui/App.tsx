import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import {
  buildYearsArray,
  DEFAULT_DATA_RANGE,
  type AlignModeOption,
  type BoxofficePayload,
  type CountryFilterOption,
  type DataRangePayload,
  type DataYearRange,
  type ExportConfigPayload,
  type MonthlyDisplayMode,
  type MonthlyMetricOption,
  type MovieSearchCandidate,
  type MovieSearchPayload,
  type ShareGroupByOption,
  type ShareViewMode,
  type SheetExportResult,
  type SheetExportSpec,
  type TopMetricOption,
} from "../types";
import { buildCustomPresets, CustomChart, type CustomPreset } from "./components/CustomChart";
import { DistributorShareChart } from "./components/DistributorShareChart";
import { MonthlyChart } from "./components/MonthlyChart";
import { TopMoviesChart } from "./components/TopMoviesChart";
import { WeeklyTrendChart } from "./components/WeeklyTrendChart";
import { YearlyOverviewChart } from "./components/YearlyOverviewChart";
import { describeChartKindKo } from "./utils/sheetExport";

const DEFAULT_WEEKLY_MOVIES = ["명량", "극한직업", "기생충", "서울의 봄", "파묘"];

function extractToolErrorText(result: { content?: Array<{ type: string; text?: string }> }): string {
  const textBlock = result.content?.find((item) => item.type === "text" && item.text);
  return textBlock?.text ?? "도구 실행 중 오류가 발생했습니다.";
}

function isBoxofficeViewPayload(raw: unknown): raw is BoxofficePayload {
  return Boolean(raw && typeof raw === "object" && "view" in raw);
}

function mergeRangeWithPayload(
  prev: DataYearRange,
  payload: BoxofficePayload
): DataYearRange {
  if (payload.dataRange) {
    return payload.dataRange;
  }
  const observedYears: number[] = [];
  if (payload.view === "yearly" || payload.view === "monthly") {
    for (const r of payload.rows) {
      if (Number.isFinite(r.year)) observedYears.push(r.year);
    }
  } else if (payload.view === "share") {
    observedYears.push(payload.startYear, payload.endYear);
  }
  if (observedYears.length === 0) return prev;
  const minYear = Math.min(prev.minYear, ...observedYears);
  const maxYear = Math.max(prev.maxYear, ...observedYears);
  if (minYear === prev.minYear && maxYear === prev.maxYear) return prev;
  return {
    ...prev,
    minYear,
    maxYear,
    years: buildYearsArray(minYear, maxYear),
  };
}

export default function App() {
  const [data, setData] = useState<BoxofficePayload | null>(null);
  const [dataRange, setDataRange] = useState<DataYearRange>(DEFAULT_DATA_RANGE);
  const [loading, setLoading] = useState(false);
  const [toolError, setToolError] = useState<string | null>(null);
  const [lastMovies, setLastMovies] = useState<string[]>(DEFAULT_WEEKLY_MOVIES);

  const exportBuilderRef = useRef<(() => SheetExportSpec) | null>(null);
  const [exportConfig, setExportConfig] = useState<ExportConfigPayload | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportDraft, setExportDraft] = useState<SheetExportSpec | null>(null);
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState("");
  const [sheetNameInput, setSheetNameInput] = useState("");
  const [includeChartInput, setIncludeChartInput] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<SheetExportResult | null>(null);

  const { app, error } = useApp({
    appInfo: { name: "boxoffice-dashboard", version: "2.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolinput = () => {
        setLoading(true);
        setToolError(null);
        setExportOpen(false);
        setExportError(null);
      };

      createdApp.ontoolresult = (result) => {
        setLoading(false);
        if (result.isError) {
          setToolError(extractToolErrorText(result));
          return;
        }
        if (isBoxofficeViewPayload(result.structuredContent)) {
          const payload = result.structuredContent;
          setData(payload);
          setDataRange((prev) => mergeRangeWithPayload(prev, payload));
          setToolError(null);
          setExportOpen(false);
          setExportError(null);
          setExportResult(null);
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

  const refreshExportConfig = useCallback(async () => {
    if (!app) return;
    try {
      const res = await app.callServerTool({ name: "get_export_config", arguments: {} });
      if (!res.isError && res.structuredContent) {
        const sc = res.structuredContent as Record<string, unknown>;
        if (sc.kind === "export_config") {
          setExportConfig(sc as unknown as ExportConfigPayload);
        }
      }
    } catch {
      // Ignore if host/server does not expose export config
    }
  }, [app]);

  const refreshDataRange = useCallback(async () => {
    if (!app) return;
    try {
      const res = await app.callServerTool({ name: "get_data_range", arguments: {} });
      if (!res.isError && res.structuredContent) {
        const sc = res.structuredContent as Partial<DataRangePayload>;
        if (sc.kind === "data_range" && sc.dataRange) {
          setDataRange(sc.dataRange);
        }
      }
    } catch {
      // Ignore if host/server does not expose get_data_range
    }
  }, [app]);

  useEffect(() => {
    void refreshExportConfig();
    void refreshDataRange();
  }, [refreshExportConfig, refreshDataRange]);

  const callTool = async (name: string, args: Record<string, unknown>) => {
    if (!app) return;
    setLoading(true);
    setToolError(null);
    setExportOpen(false);
    setExportError(null);
    try {
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        setToolError(extractToolErrorText(res));
        return;
      }
      if (isBoxofficeViewPayload(res.structuredContent)) {
        const payload = res.structuredContent;
        setData(payload);
        setDataRange((prev) => mergeRangeWithPayload(prev, payload));
        setExportResult(null);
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

  const handleToggleExportDrawer = () => {
    if (exportOpen) {
      setExportOpen(false);
      return;
    }
    const builder = exportBuilderRef.current;
    if (!builder) return;
    const draft = builder();
    setExportDraft(draft);
    setSheetNameInput(draft.sheetName || draft.title);
    setIncludeChartInput(Boolean(draft.chart && draft.chart.kind !== "NONE"));
    setExportError(null);
    setExportOpen(true);
    void refreshExportConfig();
  };

  const handleExportToSheet = async () => {
    if (!app || !exportDraft || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const res = await app.callServerTool({
        name: "export_to_google_sheet",
        arguments: {
          ...exportDraft,
          sheetName: sheetNameInput.trim() || exportDraft.sheetName || exportDraft.title,
          spreadsheetId: spreadsheetIdInput.trim() || undefined,
          includeChart: includeChartInput,
        },
      });
      if (res.isError) {
        setExportError(extractToolErrorText(res));
        return;
      }
      const sc = res.structuredContent as Record<string, unknown> | undefined;
      if (sc && sc.kind === "sheet_export_result") {
        setExportResult(sc as unknown as SheetExportResult);
        setExportOpen(false);
      } else {
        setExportError("저장 결과를 확인할 수 없습니다.");
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Google Sheets 저장 중 오류가 발생했습니다.");
    } finally {
      setExporting(false);
    }
  };

  const handleOpenSheetUrl = async (url: string) => {
    const canHostOpen = Boolean(app?.getHostCapabilities()?.openLinks);
    if (app && canHostOpen) {
      try {
        await app.openLink({ url });
        return;
      } catch {
        // Fallback to window.open below
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const searchMovies = useCallback(
    async (query: string): Promise<MovieSearchCandidate[]> => {
      if (!app) return [];
      const res = await app.callServerTool({
        name: "search_movies",
        arguments: { query, limit: 12 },
      });
      if (res.isError || !res.structuredContent) {
        return [];
      }
      const payload = res.structuredContent as unknown as MovieSearchPayload;
      return Array.isArray(payload.candidates) ? payload.candidates : [];
    },
    [app]
  );

  if (error) {
    return (
      <div className="dashboard">
        <div className="status-banner status-error">호스트 연결 오류: {error.message}</div>
      </div>
    );
  }

  const activeView = data?.view;
  const yearCount = Math.max(1, dataRange.maxYear - dataRange.minYear + 1);
  const shortRange = `${String(dataRange.minYear).slice(-2)}~${String(dataRange.maxYear).slice(-2)}`;
  const customPresets = buildCustomPresets(dataRange);

  return (
    <div className="dashboard">
      <header className="header">
        <div className="title-block">
          <h1>
            한국 박스오피스 인사이트 대시보드 ({dataRange.minYear}~{dataRange.maxYear})
          </h1>
          <p>
            Gemini Enterprise · BigQuery {yearCount}개년 장기 트렌드 MCP App
            {dataRange.latestDate ? ` · 최신 데이터 ${dataRange.latestDate}` : ""}
          </p>
        </div>
        <div className="header-actions">
          {loading && <span className="status-loading">BigQuery 조회 중...</span>}
          <button
            type="button"
            className="sheet-btn"
            disabled={!app || !data || loading || exporting}
            onClick={handleToggleExportDrawer}
            title="현재 화면의 데이터와 그래프를 Google Sheets로 저장합니다"
          >
            {exporting ? "Google Sheets 저장 중..." : "Google Sheets로 저장"}
          </button>
        </div>
      </header>

      {exportOpen && exportDraft && (
        <section className="export-drawer" aria-label="Google Sheets 저장 설정">
          <div className="export-drawer-head">
            <div>
              <strong>Google Sheets로 현재 결과 및 그래프 저장</strong>
              <div className="export-meta">
                <span>데이터: {exportDraft.rows.length}행 × {exportDraft.headers.length}열</span>
                <span className="export-badge">{describeChartKindKo(exportDraft.chart)}</span>
                {exportConfig?.authMode === "user_oauth" && (
                  <span className="export-badge">내 Google 계정 (OAuth 연동)</span>
                )}
              </div>
            </div>
            <button
              type="button"
              className="chip-remove"
              aria-label="저장 패널 닫기"
              onClick={() => setExportOpen(false)}
            >
              ×
            </button>
          </div>

          <div className="export-grid">
            <label className="export-field">
              <span>시트 탭 이름</span>
              <input
                type="text"
                className="movie-input"
                value={sheetNameInput}
                onChange={(e) => setSheetNameInput(e.target.value)}
                placeholder="예: 연간결산_규모"
                disabled={exporting}
              />
            </label>

            <label className="export-field">
              <span>대상 스프레드시트 URL 또는 ID (선택)</span>
              <input
                type="text"
                className="movie-input"
                value={spreadsheetIdInput}
                onChange={(e) => setSpreadsheetIdInput(e.target.value)}
                placeholder={
                  exportConfig?.authMode === "user_oauth"
                    ? "미입력 시 내 Google Drive에 새 스프레드시트 생성 (기존 시트 URL 입력 시 새 탭 추가)"
                    : exportConfig?.hasDefaultSpreadsheet
                      ? `미입력 시 기본 시트(${exportConfig.defaultSpreadsheetHint})에 새 탭 추가`
                      : "미입력 시 새 스프레드시트 생성 (기존 시트 URL 입력 시 새 탭 추가)"
                }
                disabled={exporting}
              />
            </label>
          </div>

          <div className="export-footer">
            <label className="export-checkbox">
              <input
                type="checkbox"
                checked={includeChartInput}
                disabled={exporting || !exportDraft.chart || exportDraft.chart.kind === "NONE"}
                onChange={(e) => setIncludeChartInput(e.target.checked)}
              />
              <span>화면 그래프를 Google Sheets 차트로 함께 구현</span>
            </label>

            <div className="export-actions">
              <button
                type="button"
                className="tab-btn"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
              >
                취소
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={exporting || exportDraft.rows.length === 0}
                onClick={handleExportToSheet}
              >
                {exporting ? "저장 중..." : "시트에 저장하기"}
              </button>
            </div>
          </div>

          {exportError && (
            <div className="status-banner status-error" style={{ marginTop: 10, marginBottom: 0 }}>
              {exportError}
            </div>
          )}
        </section>
      )}

      {exportResult && (
        <div className="status-banner status-success">
          <div className="export-result-row">
            <div>
              <strong>Google Sheets 저장 완료!</strong>{" "}
              <span>
                탭 <code>{exportResult.sheetTitle}</code> ({exportResult.rowCount}행 ·{" "}
                {exportResult.chartCreated
                  ? `${exportResult.chartKind} 차트 포함`
                  : "표 데이터 저장"}
                )
              </span>
            </div>
            <div className="export-result-actions">
              <button
                type="button"
                className="sheet-link-btn"
                onClick={() => handleOpenSheetUrl(exportResult.spreadsheetUrl)}
              >
                Google Sheets 열기 ↗
              </button>
              <button
                type="button"
                className="chip-remove"
                aria-label="알림 닫기"
                onClick={() => setExportResult(null)}
              >
                ×
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="nav-tabs" aria-label="대시보드 뷰 전환">
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "yearly" ? "active" : ""}`}
          onClick={() =>
            callTool("get_yearly_overview", {
              benchmarkYear: Math.min(Math.max(2019, dataRange.minYear), dataRange.maxYear),
            })
          }
        >
          연간 산업 결산
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "monthly" ? "active" : ""}`}
          onClick={() =>
            callTool("get_monthly_boxoffice", {
              compareTarget: "2019",
              metric: "audience",
            })
          }
        >
          월별·시즌성 추이
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "top20" ? "active" : ""}`}
          onClick={() =>
            callTool("get_top_movies", {
              scope: "ALL",
              metric: "audience",
              countryFilter: "ALL",
            })
          }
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
          주간·드롭률 추이
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "share" ? "active" : ""}`}
          onClick={() =>
            callTool("get_distributor_share", {
              mode: "snapshot",
              groupBy: "distributor",
            })
          }
        >
          배급·장르 생태계
        </button>
        <button
          type="button"
          disabled={!app || loading}
          className={`tab-btn ${activeView === "custom" ? "active" : ""}`}
          onClick={() => callTool("analyze_custom_boxoffice", customPresets[0].args)}
        >
          자유 분석 ({shortRange})
        </button>
      </nav>

      {toolError && <div className="status-banner status-error">{toolError}</div>}

      {!data ? (
        <div className="panel">
          <div className="empty-state">
            {loading
              ? "박스오피스 데이터를 불러오는 중입니다..."
              : `상단 탭을 선택하거나 프롬프트로 ${dataRange.minYear}~${dataRange.maxYear} 박스오피스 데이터를 조회해 주세요.`}
          </div>
        </div>
      ) : (
        <>
          {data.view === "yearly" && (
            <YearlyOverviewChart
              data={data}
              dataRange={dataRange}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
              onChangeParams={(startYear, endYear, benchmarkYear) =>
                callTool("get_yearly_overview", { startYear, endYear, benchmarkYear })
              }
              onDrilldownYear={(year) =>
                callTool("get_top_movies", {
                  scope: String(year),
                  metric: "audience",
                  countryFilter: "ALL",
                })
              }
            />
          )}

          {data.view === "monthly" && (
            <MonthlyChart
              data={data}
              dataRange={dataRange}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
              onChangeParams={(
                startYear: number,
                endYear: number,
                compareTarget: string,
                metric: MonthlyMetricOption,
                displayMode: MonthlyDisplayMode
              ) =>
                callTool("get_monthly_boxoffice", {
                  startYear,
                  endYear,
                  compareTarget,
                  metric,
                  displayMode,
                })
              }
            />
          )}

          {data.view === "top20" && (
            <TopMoviesChart
              data={data}
              dataRange={dataRange}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
              onChangeParams={(
                scope: string,
                metric: TopMetricOption,
                countryFilter: CountryFilterOption
              ) => callTool("get_top_movies", { scope, metric, countryFilter })}
              onSelectMovie={(movieToken: string) =>
                callTool("get_weekly_movie_trend", {
                  movies: [movieToken],
                  alignMode: "release_week",
                })
              }
            />
          )}

          {data.view === "weekly" && (
            <WeeklyTrendChart
              data={data}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
              onUpdateQuery={(movies: string[], alignMode: AlignModeOption) =>
                callTool("get_weekly_movie_trend", { movies, alignMode })
              }
              onSearchMovies={searchMovies}
            />
          )}

          {data.view === "share" && (
            <DistributorShareChart
              data={data}
              dataRange={dataRange}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
              onChangeParams={(params: {
                mode: ShareViewMode;
                scope: string;
                startYear: number;
                endYear: number;
                groupBy: ShareGroupByOption;
              }) => callTool("get_distributor_share", params)}
            />
          )}

          {data.view === "custom" && (
            <CustomChart
              data={data}
              dataRange={dataRange}
              loading={loading}
              exportBuilderRef={exportBuilderRef}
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
