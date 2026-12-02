export function renderPreviewPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Boxoffice MCP App - 로컬 프리뷰 호스트</title>
    <style>
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Malgun Gothic", "Segoe UI", Roboto, sans-serif;
        background: #f1f5f9;
        color: #0f172a;
      }
      body.dark {
        background: #0b1120;
        color: #e2e8f0;
      }
      .shell {
        max-width: 1100px;
        margin: 0 auto;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .host-bar {
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      body.dark .host-bar {
        background: #111827;
        border-color: #334155;
      }
      .host-top {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
      }
      .host-title h1 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }
      .host-title p {
        margin: 2px 0 0;
        font-size: 12px;
        color: #64748b;
      }
      body.dark .host-title p {
        color: #94a3b8;
      }
      .controls-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .seg {
        display: inline-flex;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 3px;
        gap: 4px;
      }
      body.dark .seg {
        background: #1e293b;
        border-color: #334155;
      }
      .btn {
        appearance: none;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #1e293b;
        border-radius: 7px;
        padding: 6px 11px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      body.dark .btn {
        background: #1e293b;
        border-color: #475569;
        color: #e2e8f0;
      }
      .btn:hover {
        border-color: #2563eb;
      }
      .seg .btn {
        border: none;
        background: transparent;
      }
      .seg .btn.active {
        background: #2563eb;
        color: #ffffff;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        font-weight: 600;
        padding: 4px 10px;
        border-radius: 999px;
        background: #e0f2fe;
        color: #0369a1;
      }
      .badge.warn {
        background: #fef3c7;
        color: #92400e;
      }
      .notice {
        display: none;
        padding: 10px 12px;
        border-radius: 8px;
        font-size: 12px;
        background: #fef3c7;
        border: 1px solid #f59e0b;
        color: #78350f;
      }
      .notice.show {
        display: block;
      }
      .frame-wrap {
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        overflow: hidden;
      }
      body.dark .frame-wrap {
        background: #0f172a;
        border-color: #334155;
      }
      iframe#mcp-app-frame {
        display: block;
        width: 100%;
        height: 620px;
        border: none;
      }
      .log-panel {
        background: #0f172a;
        color: #e2e8f0;
        border-radius: 10px;
        padding: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
      }
      .log-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 8px;
      }
      .log-body {
        max-height: 200px;
        overflow-y: auto;
        white-space: pre-wrap;
        word-break: break-word;
        line-height: 1.45;
        color: #cbd5e1;
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <section class="host-bar">
        <div class="host-top">
          <div class="host-title">
            <h1>Gemini Enterprise 로컬 프리뷰 호스트</h1>
            <p>샌드박스 iframe(ui://boxoffice/dashboard)과 MCP Apps JSON-RPC 브리지를 로컬에서 시뮬레이션합니다.</p>
          </div>
          <span id="bridge-status" class="badge">위젯 초기화 대기 중...</span>
        </div>

        <div class="controls-row">
          <div class="seg" role="group" aria-label="데이터 소스">
            <button type="button" id="mode-live" class="btn active">실제 BigQuery (/mcp)</button>
            <button type="button" id="mode-mock" class="btn">샘플 데이터 (Mock)</button>
          </div>

          <div class="seg" role="group" aria-label="테마">
            <button type="button" id="theme-light" class="btn active">라이트 모드</button>
            <button type="button" id="theme-dark" class="btn">다크 모드</button>
          </div>

          <button type="button" class="btn" data-tool="get_monthly_boxoffice" data-args='{"year":"ALL"}'>
            월별 박스오피스
          </button>
          <button type="button" class="btn" data-tool="get_top_movies" data-args='{"year":"2024","metric":"audience"}'>
            2024 Top 20
          </button>
          <button type="button" class="btn" data-tool="get_weekly_movie_trend" data-args='{"movies":["파묘","범죄도시4"],"alignMode":"release_week"}'>
            주간 추이 (파묘·범죄도시4)
          </button>
          <button type="button" class="btn" data-tool="get_distributor_share" data-args='{"year":"2024","groupBy":"distributor"}'>
            배급사 점유율
          </button>
          <button type="button" class="btn" id="btn-custom-preset">
            자유 분석 (상영작수·매출)
          </button>
          <button type="button" id="btn-list-tools" class="btn">tools/list 확인</button>
        </div>

        <div id="fallback-notice" class="notice"></div>
      </section>

      <section class="frame-wrap">
        <iframe id="mcp-app-frame" sandbox="allow-scripts" title="Boxoffice MCP App"></iframe>
      </section>

      <section class="log-panel">
        <div class="log-header">
          <strong>MCP Host ↔ App 통신 로그</strong>
          <button type="button" id="btn-clear-log" class="btn" style="padding: 3px 8px;">로그 지우기</button>
        </div>
        <div id="log-output" class="log-body"></div>
      </section>
    </div>

    <script>
      (function () {
        const frame = document.getElementById("mcp-app-frame");
        const statusBadge = document.getElementById("bridge-status");
        const fallbackNotice = document.getElementById("fallback-notice");
        const logOutput = document.getElementById("log-output");

        let dataMode = "live";
        let currentTheme = "light";
        let rpcSeq = 1;
        let initialized = false;

        function appendLog(tag, detail) {
          const time = new Date().toLocaleTimeString("ko-KR", { hour12: false });
          const text = typeof detail === "string" ? detail : JSON.stringify(detail);
          logOutput.textContent += "[" + time + "] [" + tag + "] " + text + "\\n";
          logOutput.scrollTop = logOutput.scrollHeight;
        }

        function setStatus(text, isWarn) {
          statusBadge.textContent = text;
          statusBadge.className = isWarn ? "badge warn" : "badge";
        }

        function setNotice(message) {
          if (!message) {
            fallbackNotice.className = "notice";
            fallbackNotice.textContent = "";
            return;
          }
          fallbackNotice.className = "notice show";
          fallbackNotice.textContent = message;
        }

        function buildHostContext(theme) {
          const isDark = theme === "dark";
          return {
            theme,
            platform: "web",
            displayMode: "inline",
            locale: "ko-KR",
            timeZone: "Asia/Seoul",
            styles: {
              variables: isDark
                ? {
                    "--color-background-primary": "#0f172a",
                    "--color-background-secondary": "#1e293b",
                    "--color-background-tertiary": "#334155",
                    "--color-text-primary": "#f1f5f9",
                    "--color-text-secondary": "#94a3b8",
                    "--color-border-primary": "#334155",
                    "--font-sans": "-apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif",
                  }
                : {
                    "--color-background-primary": "#f8fafc",
                    "--color-background-secondary": "#ffffff",
                    "--color-background-tertiary": "#f1f5f9",
                    "--color-text-primary": "#0f172a",
                    "--color-text-secondary": "#64748b",
                    "--color-border-primary": "#e2e8f0",
                    "--font-sans": "-apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif",
                  },
            },
          };
        }

        async function callMcpEndpoint(method, params) {
          const res = await fetch("/mcp", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: rpcSeq++,
              method,
              params: params || {},
            }),
          });

          const rawText = await res.text();
          const contentType = res.headers.get("content-type") || "";
          let parsed;
          if (contentType.includes("text/event-stream")) {
            const dataLines = rawText
              .split(/\\r?\\n/)
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6));
            parsed = JSON.parse(dataLines[dataLines.length - 1]);
          } else {
            parsed = JSON.parse(rawText);
          }

          if (parsed.error) {
            throw new Error(parsed.error.message || "MCP RPC Error");
          }
          return parsed.result;
        }

        // Mock dataset for offline/unauthenticated UI verification
        function runMockTool(name, args) {
          const a = args || {};
          if (name === "get_monthly_boxoffice") {
            const year = a.year || "ALL";
            const metric = a.metric || "audience";
            const y24 = [
              { year: 2024, month: 1, total_audience: 7850000, total_sales: 76200000000, movie_count: 142, korean_audience: 3200000, foreign_audience: 4650000 },
              { year: 2024, month: 2, total_audience: 11420000, total_sales: 111800000000, movie_count: 138, korean_audience: 8950000, foreign_audience: 2470000 },
              { year: 2024, month: 3, total_audience: 11680000, total_sales: 114500000000, movie_count: 155, korean_audience: 8400000, foreign_audience: 3280000 },
              { year: 2024, month: 4, total_audience: 9320000, total_sales: 90100000000, movie_count: 149, korean_audience: 7100000, foreign_audience: 2220000 },
              { year: 2024, month: 5, total_audience: 11250000, total_sales: 109400000000, movie_count: 164, korean_audience: 8250000, foreign_audience: 3000000 },
              { year: 2024, month: 6, total_audience: 10840000, total_sales: 105200000000, movie_count: 151, korean_audience: 3900000, foreign_audience: 6940000 },
              { year: 2024, month: 7, total_audience: 12190000, total_sales: 119600000000, movie_count: 158, korean_audience: 6450000, foreign_audience: 5740000 },
              { year: 2024, month: 8, total_audience: 11950000, total_sales: 116100000000, movie_count: 161, korean_audience: 7400000, foreign_audience: 4550000 },
              { year: 2024, month: 9, total_audience: 9870000, total_sales: 96300000000, movie_count: 147, korean_audience: 7600000, foreign_audience: 2270000 },
              { year: 2024, month: 10, total_audience: 6420000, total_sales: 62500000000, movie_count: 169, korean_audience: 3800000, foreign_audience: 2620000 },
              { year: 2024, month: 11, total_audience: 7150000, total_sales: 69800000000, movie_count: 162, korean_audience: 3400000, foreign_audience: 3750000 },
              { year: 2024, month: 12, total_audience: 13180000, total_sales: 128900000000, movie_count: 154, korean_audience: 8650000, foreign_audience: 4530000 },
            ];
            const y25 = [
              { year: 2025, month: 1, total_audience: 9120000, total_sales: 89400000000, movie_count: 146, korean_audience: 5600000, foreign_audience: 3520000 },
              { year: 2025, month: 2, total_audience: 7480000, total_sales: 73100000000, movie_count: 134, korean_audience: 4100000, foreign_audience: 3380000 },
              { year: 2025, month: 3, total_audience: 8240000, total_sales: 81200000000, movie_count: 159, korean_audience: 3750000, foreign_audience: 4490000 },
              { year: 2025, month: 4, total_audience: 7690000, total_sales: 75300000000, movie_count: 152, korean_audience: 5120000, foreign_audience: 2570000 },
              { year: 2025, month: 5, total_audience: 9850000, total_sales: 97200000000, movie_count: 168, korean_audience: 4820000, foreign_audience: 5030000 },
              { year: 2025, month: 6, total_audience: 9410000, total_sales: 92800000000, movie_count: 149, korean_audience: 4210000, foreign_audience: 5200000 },
              { year: 2025, month: 7, total_audience: 11040000, total_sales: 109100000000, movie_count: 163, korean_audience: 5900000, foreign_audience: 5140000 },
              { year: 2025, month: 8, total_audience: 10680000, total_sales: 105400000000, movie_count: 166, korean_audience: 6250000, foreign_audience: 4430000 },
              { year: 2025, month: 9, total_audience: 8120000, total_sales: 79900000000, movie_count: 145, korean_audience: 4680000, foreign_audience: 3440000 },
              { year: 2025, month: 10, total_audience: 7350000, total_sales: 72100000000, movie_count: 171, korean_audience: 4120000, foreign_audience: 3230000 },
              { year: 2025, month: 11, total_audience: 7890000, total_sales: 77800000000, movie_count: 157, korean_audience: 3560000, foreign_audience: 4330000 },
              { year: 2025, month: 12, total_audience: 12050000, total_sales: 119200000000, movie_count: 160, korean_audience: 6150000, foreign_audience: 5900000 },
            ];
            const enrich = (r) => {
              const kRatio = r.total_audience > 0 ? r.korean_audience / r.total_audience : 0.5;
              const kSales = Math.round(r.total_sales * kRatio);
              const kMovies = Math.round(r.movie_count * 0.42);
              return {
                ...r,
                korean_sales: kSales,
                foreign_sales: r.total_sales - kSales,
                korean_movie_count: kMovies,
                foreign_movie_count: r.movie_count - kMovies,
              };
            };
            const rows = (year === "2024" ? y24 : year === "2025" ? y25 : y24.concat(y25)).map(enrich);
            return {
              content: [{ type: "text", text: "[Mock] " + year + " 월별 박스오피스 샘플 데이터" }],
              structuredContent: { view: "monthly", year, metric, rows },
            };
          }

          if (name === "get_top_movies") {
            const year = a.year || "2024";
            const metric = a.metric || "audience";
            const list24 = [
              { movie_name: "파묘", release_date: "2024-02-22", distributor: "(주)쇼박스", country: "한국", genre: "미스터리", year_audience: 11914784, year_sales: 115157490414, cumulative_audience: 11914784 },
              { movie_name: "범죄도시4", release_date: "2024-04-24", distributor: "주식회사 에이비오엔터테인먼트", country: "한국", genre: "액션", year_audience: 11502779, year_sales: 110050000000, cumulative_audience: 11502779 },
              { movie_name: "인사이드 아웃 2", release_date: "2024-06-12", distributor: "월트디즈니컴퍼니코리아", country: "미국", genre: "애니메이션", year_audience: 8799013, year_sales: 84510000000, cumulative_audience: 8799013 },
              { movie_name: "베테랑2", release_date: "2024-09-13", distributor: "(주)씨제이이엔엠", country: "한국", genre: "액션", year_audience: 7525339, year_sales: 72480000000, cumulative_audience: 7525339 },
              { movie_name: "파일럿", release_date: "2024-07-31", distributor: "롯데컬처웍스(주)롯데엔터테인먼트", country: "한국", genre: "코미디", year_audience: 4718036, year_sales: 44120000000, cumulative_audience: 4718036 },
              { movie_name: "서울의 봄", release_date: "2023-11-22", distributor: "플러스엠 엔터테인먼트", country: "한국", genre: "드라마", year_audience: 4265120, year_sales: 41890000000, cumulative_audience: 13128419 },
              { movie_name: "웡카", release_date: "2024-01-31", distributor: "워너브러더스 코리아(주)", country: "미국", genre: "판타지", year_audience: 3531717, year_sales: 34050000000, cumulative_audience: 3531717 },
              { movie_name: "모아나 2", release_date: "2024-11-27", distributor: "월트디즈니컴퍼니코리아", country: "미국", genre: "애니메이션", year_audience: 3352000, year_sales: 31900000000, cumulative_audience: 3352000 },
              { movie_name: "소방관", release_date: "2024-12-04", distributor: "(주)바이포엠스튜디오", country: "한국", genre: "드라마", year_audience: 3317000, year_sales: 31200000000, cumulative_audience: 3317000 },
              { movie_name: "하얼빈", release_date: "2024-12-24", distributor: "(주)씨제이이엔엠", country: "한국", genre: "드라마", year_audience: 2750000, year_sales: 26400000000, cumulative_audience: 2750000 },
              { movie_name: "데드풀과 울버린", release_date: "2024-07-24", distributor: "월트디즈니컴퍼니코리아", country: "미국", genre: "액션", year_audience: 1995000, year_sales: 20100000000, cumulative_audience: 1995000 },
              { movie_name: "탈주", release_date: "2024-07-03", distributor: "플러스엠 엔터테인먼트", country: "한국", genre: "액션", year_audience: 2561000, year_sales: 24500000000, cumulative_audience: 2561000 },
              { movie_name: "에이리언: 로물루스", release_date: "2024-08-14", distributor: "월트디즈니컴퍼니코리아", country: "미국", genre: "SF", year_audience: 2021000, year_sales: 20400000000, cumulative_audience: 2021000 },
              { movie_name: "위키드", release_date: "2024-11-20", distributor: "유니버설픽쳐스인터내셔널 코리아", country: "미국", genre: "뮤지컬", year_audience: 2050000, year_sales: 20800000000, cumulative_audience: 2050000 },
              { movie_name: "핸섬가이즈", release_date: "2024-06-26", distributor: "(주)넥스트엔터테인먼트월드(NEW)", country: "한국", genre: "코미디", year_audience: 1774000, year_sales: 16900000000, cumulative_audience: 1774000 },
              { movie_name: "시민덕희", release_date: "2024-01-24", distributor: "(주)쇼박스", country: "한국", genre: "드라마", year_audience: 1710000, year_sales: 16200000000, cumulative_audience: 1710000 },
              { movie_name: "듄: 파트2", release_date: "2024-02-28", distributor: "워너브러더스 코리아(주)", country: "미국", genre: "SF", year_audience: 2012000, year_sales: 23400000000, cumulative_audience: 2012000 },
              { movie_name: "쿵푸팬더4", release_date: "2024-04-10", distributor: "유니버설픽쳐스인터내셔널 코리아", country: "미국", genre: "애니메이션", year_audience: 1776000, year_sales: 16800000000, cumulative_audience: 1776000 },
              { movie_name: "건국전쟁", release_date: "2024-02-01", distributor: "다큐스토리", country: "한국", genre: "다큐멘터리", year_audience: 1173000, year_sales: 10900000000, cumulative_audience: 1173000 },
              { movie_name: "사랑의 하츄핑", release_date: "2024-08-07", distributor: "(주)쇼박스", country: "한국", genre: "애니메이션", year_audience: 1240000, year_sales: 11300000000, cumulative_audience: 1240000 },
            ];
            const list25 = [
              { movie_name: "미키 17", release_date: "2025-02-28", distributor: "워너브러더스 코리아(주)", country: "미국", genre: "SF", year_audience: 5420000, year_sales: 55100000000, cumulative_audience: 5420000 },
              { movie_name: "야당", release_date: "2025-04-16", distributor: "플러스엠 엔터테인먼트", country: "한국", genre: "범죄", year_audience: 4180000, year_sales: 40600000000, cumulative_audience: 4180000 },
              { movie_name: "승부", release_date: "2025-03-26", distributor: "(주)바이포엠스튜디오", country: "한국", genre: "드라마", year_audience: 3290000, year_sales: 31800000000, cumulative_audience: 3290000 },
              { movie_name: "하얼빈", release_date: "2024-12-24", distributor: "(주)씨제이이엔엠", country: "한국", genre: "드라마", year_audience: 2950000, year_sales: 28700000000, cumulative_audience: 5700000 },
              { movie_name: "히트맨2", release_date: "2025-01-22", distributor: "(주)바이포엠스튜디오", country: "한국", genre: "코미디", year_audience: 2540000, year_sales: 24300000000, cumulative_audience: 2540000 },
              { movie_name: "검은 수녀들", release_date: "2025-01-24", distributor: "(주)넥스트엔터테인먼트월드(NEW)", country: "한국", genre: "미스터리", year_audience: 1960000, year_sales: 18900000000, cumulative_audience: 1960000 },
              { movie_name: "캡틴 아메리카: 브레이브 뉴 월드", release_date: "2025-02-12", distributor: "월트디즈니컴퍼니코리아", country: "미국", genre: "액션", year_audience: 1820000, year_sales: 18400000000, cumulative_audience: 1820000 },
              { movie_name: "말할 수 없는 비밀", release_date: "2025-01-27", distributor: "플러스엠 엔터테인먼트", country: "한국", genre: "멜로/로맨스", year_audience: 1150000, year_sales: 11100000000, cumulative_audience: 1150000 },
              { movie_name: "극장판 진격의 거인 완결편", release_date: "2025-03-13", distributor: "애니플러스", country: "일본", genre: "애니메이션", year_audience: 980000, year_sales: 10200000000, cumulative_audience: 980000 },
              { movie_name: "소방관", release_date: "2024-12-04", distributor: "(주)바이포엠스튜디오", country: "한국", genre: "드라마", year_audience: 920000, year_sales: 8800000000, cumulative_audience: 4237000 },
            ];
            const source = (year === "2025" ? list25 : list24).slice();
            source.sort((x, y) =>
              metric === "audience" ? y.year_audience - x.year_audience : y.year_sales - x.year_sales
            );
            return {
              content: [{ type: "text", text: "[Mock] " + year + "년 Top 20 샘플 데이터" }],
              structuredContent: { view: "top20", year, metric, rows: source },
            };
          }

          if (name === "get_weekly_movie_trend") {
            const movies = Array.isArray(a.movies) && a.movies.length ? a.movies.slice(0, 5) : ["파묘", "범죄도시4"];
            const alignMode = a.alignMode || "release_week";
            const curves = [
              [2200000, 3150000, 2100000, 1450000, 920000, 610000, 420000, 310000, 220000, 160000, 120000, 90000, 65000],
              [3450000, 2850000, 1980000, 1120000, 740000, 480000, 310000, 200000, 140000, 95000, 60000, 42000, 28000],
              [1480000, 2120000, 1790000, 1260000, 880000, 590000, 410000, 280000, 190000, 130000, 85000, 55000, 38000],
            ];
            const rows = [];
            movies.forEach((movie, mIdx) => {
              const seed = movie.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
              const curve = curves[mIdx % curves.length];
              const scale = 0.75 + ((seed % 40) / 100);
              let cum = 0;
              for (let w = 0; w <= 10; w++) {
                const aud = Math.round(curve[w] * scale);
                cum += aud;
                let weekKey = String(w);
                if (alignMode === "calendar") {
                  const baseDate = new Date(2024, 1 + (mIdx * 2), 19 + w * 7);
                  weekKey = baseDate.toISOString().slice(0, 10);
                }
                rows.push({
                  movie_name: movie,
                  week_key: weekKey,
                  weekly_audience: aud,
                  weekly_sales: aud * 9700,
                  cumulative_audience: cum,
                });
              }
            });
            return {
              content: [{ type: "text", text: "[Mock] " + movies.join(", ") + " 주간 추이 샘플 데이터" }],
              structuredContent: { view: "weekly", movies, alignMode, rows },
            };
          }

          if (name === "analyze_custom_boxoffice") {
            const xKey = a.xKey || "category";
            const series = Array.isArray(a.series) ? a.series : [{ key: "value", label: "수치" }];
            let rows = [];
            if (xKey === "ym") {
              const monthly = runMockTool("get_monthly_boxoffice", { year: "ALL" }).structuredContent.rows;
              rows = monthly.map((m) => ({
                ym: m.year + "-" + String(m.month).padStart(2, "0"),
                total_sales: m.total_sales,
                movie_count: m.movie_count,
                total_audience: m.total_audience,
              }));
            } else if (xKey === "rating") {
              rows = [
                { rating: "12세이상관람가", total_audience: 96500000, total_screenings: 4520000 },
                { rating: "15세이상관람가", total_audience: 79400000, total_screenings: 3810000 },
                { rating: "전체관람가", total_audience: 39800000, total_screenings: 1940000 },
                { rating: "청소년관람불가", total_audience: 8900000, total_screenings: 520000 },
                { rating: "미상", total_audience: 1100000, total_screenings: 90000 },
              ];
            } else if (xKey === "weekday_name") {
              rows = [
                { weekday_name: "월", avg_audience: 192000 },
                { weekday_name: "화", avg_audience: 198000 },
                { weekday_name: "수", avg_audience: 265000 },
                { weekday_name: "목", avg_audience: 224000 },
                { weekday_name: "금", avg_audience: 348000 },
                { weekday_name: "토", avg_audience: 642000 },
                { weekday_name: "일", avg_audience: 589000 },
              ];
            } else if (xKey === "director") {
              rows = [
                { director: "장재현", total_audience: 11914784 },
                { director: "허명행", total_audience: 11502779 },
                { director: "켈시 만", total_audience: 8799013 },
                { director: "류승완", total_audience: 7525339 },
                { director: "봉준호", total_audience: 5420000 },
                { director: "우민호", total_audience: 5700000 },
                { director: "김한결", total_audience: 4718036 },
                { director: "김성수", total_audience: 4265120 },
                { director: "황병국", total_audience: 4180000 },
                { director: "곽경택", total_audience: 4237000 },
              ];
            } else {
              rows = [1, 2, 3, 4, 5].map((idx) => {
                const row = {};
                row[xKey] = "항목 " + idx;
                series.forEach((s, sIdx) => {
                  row[s.key] = (6 - idx) * (sIdx + 1) * 100000;
                });
                return row;
              });
            }
            return {
              content: [{ type: "text", text: "[Mock] '" + (a.title || "맞춤 분석") + "' 샘플 데이터" }],
              structuredContent: {
                view: "custom",
                title: a.title || "맞춤 분석",
                description: a.description || "",
                sql: a.sql || "",
                chartType: a.chartType || "bar",
                xKey,
                series,
                rows,
              },
            };
          }

          const year = a.year || "2024";
          const groupBy = a.groupBy || "distributor";
          const distRows = [
            { name: "월트디즈니컴퍼니코리아", total_audience: 21500000, total_sales: 211000000000, total_screenings: 980000 },
            { name: "(주)쇼박스", total_audience: 16200000, total_sales: 155000000000, total_screenings: 710000 },
            { name: "(주)씨제이이엔엠", total_audience: 14900000, total_sales: 144000000000, total_screenings: 685000 },
            { name: "주식회사 에이비오엔터테인먼트", total_audience: 12100000, total_sales: 115000000000, total_screenings: 540000 },
            { name: "플러스엠 엔터테인먼트", total_audience: 10800000, total_sales: 104000000000, total_screenings: 520000 },
            { name: "롯데컬처웍스(주)롯데엔터테인먼트", total_audience: 9700000, total_sales: 92000000000, total_screenings: 495000 },
            { name: "워너브러더스 코리아(주)", total_audience: 8900000, total_sales: 91000000000, total_screenings: 430000 },
            { name: "유니버설픽쳐스인터내셔널 코리아", total_audience: 7400000, total_sales: 73000000000, total_screenings: 390000 },
            { name: "(주)넥스트엔터테인먼트월드(NEW)", total_audience: 5800000, total_sales: 55000000000, total_screenings: 310000 },
            { name: "(주)바이포엠스튜디오", total_audience: 4900000, total_sales: 47000000000, total_screenings: 260000 },
            { name: "기타", total_audience: 10900000, total_sales: 103000000000, total_screenings: 780000 },
          ];
          const genreRows = [
            { name: "액션", total_audience: 28500000, total_sales: 279000000000, total_screenings: 1320000 },
            { name: "드라마", total_audience: 23400000, total_sales: 225000000000, total_screenings: 1180000 },
            { name: "애니메이션", total_audience: 19800000, total_sales: 189000000000, total_screenings: 960000 },
            { name: "미스터리", total_audience: 14100000, total_sales: 136000000000, total_screenings: 640000 },
            { name: "코미디", total_audience: 11200000, total_sales: 106000000000, total_screenings: 580000 },
            { name: "SF", total_audience: 7600000, total_sales: 81000000000, total_screenings: 370000 },
            { name: "판타지", total_audience: 5100000, total_sales: 49000000000, total_screenings: 260000 },
            { name: "범죄", total_audience: 4300000, total_sales: 42000000000, total_screenings: 240000 },
            { name: "뮤지컬", total_audience: 3100000, total_sales: 32000000000, total_screenings: 170000 },
            { name: "다큐멘터리", total_audience: 1800000, total_sales: 16500000000, total_screenings: 120000 },
            { name: "기타", total_audience: 4200000, total_sales: 39500000000, total_screenings: 260000 },
          ];
          const factor = year === "2025" ? 0.88 : 1;
          const base = (groupBy === "genre" ? genreRows : distRows).map((r) => ({
            name: r.name,
            total_audience: Math.round(r.total_audience * factor),
            total_sales: Math.round(r.total_sales * factor),
            total_screenings: Math.round(r.total_screenings * factor),
          }));
          const totalAudience = base.reduce((s, r) => s + r.total_audience, 0);
          const totalSales = base.reduce((s, r) => s + r.total_sales, 0);
          const totalScreenings = base.reduce((s, r) => s + r.total_screenings, 0);
          const rows = base.map((r) => ({
            ...r,
            audience_share: Number(((r.total_audience / totalAudience) * 100).toFixed(2)),
            sales_share: Number(((r.total_sales / totalSales) * 100).toFixed(2)),
          }));
          return {
            content: [{ type: "text", text: "[Mock] " + year + "년 점유율 샘플 데이터" }],
            structuredContent: { view: "share", year, groupBy, totalAudience, totalSales, totalScreenings, rows },
          };
        }

        async function executeTool(name, args, allowAutoFallback) {
          appendLog("tools/call →", { mode: dataMode, name, arguments: args });
          if (dataMode === "mock") {
            const mockRes = runMockTool(name, args);
            appendLog("tools/call ← (Mock)", mockRes.content?.[0]?.text || "OK");
            return mockRes;
          }

          try {
            const result = await callMcpEndpoint("tools/call", { name, arguments: args });
            if (result && result.isError) {
              const errMsg = result.content?.[0]?.text || "MCP tool returned isError";
              throw new Error(errMsg);
            }
            appendLog("tools/call ← (BigQuery)", result?.content?.[0]?.text || "OK");
            setNotice("");
            return result;
          } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            appendLog("tools/call ERROR", msg);
            if (allowAutoFallback) {
              setDataMode("mock");
              setNotice(
                "실제 BigQuery 조회에 실패하여(사유: " +
                  msg +
                  ") 자동으로 '샘플 데이터(Mock)' 모드로 전환했습니다. GCP 인증(gcloud auth application-default login) 후 상단에서 '실제 BigQuery (/mcp)'로 다시 전환할 수 있습니다."
              );
              const mockRes = runMockTool(name, args);
              appendLog("tools/call ← (Auto Mock Fallback)", mockRes.content?.[0]?.text || "OK");
              return mockRes;
            }
            return {
              isError: true,
              content: [{ type: "text", text: "BigQuery 호출 오류: " + msg }],
            };
          }
        }

        function postToApp(payload) {
          if (frame.contentWindow) {
            frame.contentWindow.postMessage(payload, "*");
          }
        }

        async function simulateHostToolCall(name, args, allowAutoFallback) {
          if (!initialized) return;
          postToApp({
            jsonrpc: "2.0",
            method: "ui/notifications/tool-input",
            params: { arguments: args },
          });
          const result = await executeTool(name, args, allowAutoFallback);
          postToApp({
            jsonrpc: "2.0",
            method: "ui/notifications/tool-result",
            params: result,
          });
        }

        function setDataMode(nextMode) {
          dataMode = nextMode;
          document.getElementById("mode-live").className =
            nextMode === "live" ? "btn active" : "btn";
          document.getElementById("mode-mock").className =
            nextMode === "mock" ? "btn active" : "btn";
          if (nextMode === "live") {
            setStatus("연결됨 (실제 BigQuery)", false);
          } else {
            setStatus("연결됨 (샘플 Mock 모드)", true);
          }
        }

        function setTheme(nextTheme) {
          currentTheme = nextTheme;
          document.body.className = nextTheme === "dark" ? "dark" : "";
          document.getElementById("theme-light").className =
            nextTheme === "light" ? "btn active" : "btn";
          document.getElementById("theme-dark").className =
            nextTheme === "dark" ? "btn active" : "btn";
          if (initialized) {
            postToApp({
              jsonrpc: "2.0",
              method: "ui/notifications/host-context-changed",
              params: buildHostContext(nextTheme),
            });
          }
        }

        window.addEventListener("message", async (event) => {
          if (event.source !== frame.contentWindow) return;
          const msg = event.data;
          if (!msg || msg.jsonrpc !== "2.0") return;

          if (msg.method === "ui/initialize" && msg.id !== undefined) {
            appendLog("App → Host", "ui/initialize");
            postToApp({
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                protocolVersion: (msg.params && msg.params.protocolVersion) || "2026-01-26",
                hostInfo: { name: "GE-Local-Preview-Host", version: "1.0.0" },
                hostCapabilities: {
                  serverTools: {},
                  openLinks: {},
                  logging: {},
                },
                hostContext: buildHostContext(currentTheme),
              },
            });
            return;
          }

          if (msg.method === "ui/notifications/initialized") {
            initialized = true;
            setStatus(
              dataMode === "live" ? "연결됨 (실제 BigQuery)" : "연결됨 (샘플 Mock 모드)",
              dataMode === "mock"
            );
            appendLog("App → Host", "ui/notifications/initialized (초기 차트 로드 시작)");
            await simulateHostToolCall("get_monthly_boxoffice", { year: "ALL" }, true);
            return;
          }

          if (msg.method === "tools/call" && msg.id !== undefined) {
            const p = msg.params || {};
            const res = await executeTool(p.name, p.arguments || {}, false);
            postToApp({
              jsonrpc: "2.0",
              id: msg.id,
              result: res,
            });
            return;
          }

          if (msg.method === "ui/notifications/size-changed") {
            const h = msg.params && msg.params.height;
            if (typeof h === "number" && h > 0) {
              frame.style.height = Math.max(520, Math.min(1100, h + 16)) + "px";
            }
            return;
          }

          if (msg.id !== undefined) {
            postToApp({
              jsonrpc: "2.0",
              id: msg.id,
              result: {},
            });
          }
        });

        document.getElementById("mode-live").addEventListener("click", () => {
          setNotice("");
          setDataMode("live");
          simulateHostToolCall("get_monthly_boxoffice", { year: "ALL" }, false);
        });
        document.getElementById("mode-mock").addEventListener("click", () => {
          setNotice("");
          setDataMode("mock");
          simulateHostToolCall("get_monthly_boxoffice", { year: "ALL" }, false);
        });
        document.getElementById("theme-light").addEventListener("click", () => setTheme("light"));
        document.getElementById("theme-dark").addEventListener("click", () => setTheme("dark"));
        document.getElementById("btn-clear-log").addEventListener("click", () => {
          logOutput.textContent = "";
        });
        document.getElementById("btn-list-tools").addEventListener("click", async () => {
          try {
            const res = await callMcpEndpoint("tools/list", {});
            appendLog(
              "tools/list ←",
              (res.tools || []).map((t) => ({
                name: t.name,
                resourceUri: t._meta && t._meta.ui ? t._meta.ui.resourceUri : null,
              }))
            );
          } catch (err) {
            appendLog("tools/list ERROR", err.message || String(err));
          }
        });

        document.querySelectorAll("[data-tool]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const toolName = btn.getAttribute("data-tool");
            const args = JSON.parse(btn.getAttribute("data-args") || "{}");
            simulateHostToolCall(toolName, args, false);
          });
        });

        document.getElementById("btn-custom-preset").addEventListener("click", () => {
          simulateHostToolCall(
            "analyze_custom_boxoffice",
            {
              title: "2024~2025 월별 매출액 및 상영 영화 수 추이",
              description: "월별 박스오피스 총 매출액(막대)과 중복 제외 상영 영화 수(선)를 이중축으로 비교합니다.",
              sql: "SELECT FORMAT_DATE('%Y-%m', \`날짜\`) AS ym, SUM(\`매출액\`) AS total_sales, COUNT(DISTINCT \`영화명\`) AS movie_count FROM \`{{TABLE}}\` WHERE EXTRACT(YEAR FROM \`날짜\`) IN (2024, 2025) GROUP BY ym ORDER BY ym ASC LIMIT 24",
              chartType: "combo",
              xKey: "ym",
              series: [
                { key: "total_sales", label: "월별 매출액", type: "bar", yAxisId: "y" },
                { key: "movie_count", label: "상영 영화 수", type: "line", yAxisId: "y1" },
              ],
            },
            false
          );
        });

        async function bootstrap() {
          try {
            appendLog("Host → /mcp", "resources/read ui://boxoffice/dashboard");
            const res = await callMcpEndpoint("resources/read", {
              uri: "ui://boxoffice/dashboard",
            });
            const html = res && res.contents && res.contents[0] && res.contents[0].text;
            if (!html) {
              throw new Error("Empty UI HTML resource");
            }
            appendLog("Host ← /mcp", "UI HTML 수신 완료 (" + html.length + " chars)");
            frame.srcdoc = html;
          } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            setStatus("UI 로드 실패", true);
            setNotice("UI 리소스를 불러오지 못했습니다: " + msg);
            appendLog("BOOTSTRAP ERROR", msg);
          }
        }

        bootstrap();
      })();
    </script>
  </body>
</html>`;
}
