export function renderPreviewPageHtml(): string {
  return `<!DOCTYPE html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Boxoffice MCP App (2010~2025) - 로컬 프리뷰 호스트</title>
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
        max-width: 1140px;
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
        align-items: flex-start;
        gap: 10px;
      }
      .host-top-right {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-left: auto;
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
        height: 680px;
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
            <h1>Gemini Enterprise 로컬 프리뷰 호스트 (2010~2025)</h1>
            <p>샌드박스 iframe(ui://boxoffice/dashboard)과 MCP Apps JSON-RPC 브리지를 로컬에서 시뮬레이션합니다.</p>
          </div>
          <div class="host-top-right">
            <span id="bridge-status" class="badge">위젯 초기화 대기 중...</span>
            <div class="seg" role="group" aria-label="테마">
              <button type="button" id="theme-light" class="btn active">라이트 모드</button>
              <button type="button" id="theme-dark" class="btn">다크 모드</button>
            </div>
          </div>
        </div>

        <div class="controls-row">
          <button type="button" class="btn" data-tool="get_yearly_overview" data-args='{"startYear":2010,"endYear":2025,"benchmarkYear":2019}'>
            연간 산업 결산
          </button>
          <button type="button" class="btn" data-tool="get_monthly_boxoffice" data-args='{"startYear":2010,"endYear":2025,"compareTarget":"2019","metric":"audience","displayMode":"heatmap"}'>
            시즌성 히트맵
          </button>
          <button type="button" class="btn" data-tool="get_top_movies" data-args='{"scope":"ALL","metric":"audience","countryFilter":"ALL"}'>
            역대 Top 20
          </button>
          <button type="button" class="btn" data-tool="get_weekly_movie_trend" data-args='{"movies":["명량","극한직업","기생충","서울의 봄","파묘"],"alignMode":"release_week"}'>
            주간·드롭률 비교
          </button>
          <button type="button" class="btn" data-tool="get_distributor_share" data-args='{"mode":"trend","startYear":2010,"endYear":2025,"groupBy":"distributor"}'>
            배급사 16년 추이
          </button>
          <button type="button" class="btn" id="btn-custom-preset">
            자유 분석 (객단가)
          </button>
          <button type="button" id="btn-list-tools" class="btn">tools/list 확인</button>
        </div>

        <div class="controls-row">
          <input
            type="password"
            id="oauth-token-input"
            class="btn"
            style="flex: 1; min-width: 280px; text-align: left; font-weight: 400; cursor: text;"
            placeholder="선택: 사용자 OAuth Access Token (ya29....) — Gemini Enterprise 3LO 테스트용"
            autocomplete="off"
          />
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
        const oauthTokenInput = document.getElementById("oauth-token-input");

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
          const reqHeaders = {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          };
          const userToken = oauthTokenInput && oauthTokenInput.value ? oauthTokenInput.value.trim() : "";
          if (userToken) {
            reqHeaders.Authorization = "Bearer " + userToken;
          }
          const res = await fetch("/mcp", {
            method: "POST",
            headers: reqHeaders,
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

        async function executeTool(name, args) {
          appendLog("tools/call →", { name, arguments: args });
          try {
            const result = await callMcpEndpoint("tools/call", { name, arguments: args });
            if (result && result.isError) {
              const errMsg = result.content?.[0]?.text || "MCP tool returned isError";
              throw new Error(errMsg);
            }
            appendLog("tools/call ←", result?.content?.[0]?.text || "OK");
            setStatus("연결됨 (실제 BigQuery)", false);
            setNotice("");
            return result;
          } catch (err) {
            const msg = err && err.message ? err.message : String(err);
            const isSheetExport = name === "export_to_google_sheet";
            appendLog("tools/call ERROR", msg);
            setStatus(isSheetExport ? "Google Sheets 오류" : "BigQuery 오류", true);
            setNotice(
              (isSheetExport ? "Google Sheets 저장에 실패했습니다: " : "BigQuery 조회에 실패했습니다: ") +
                msg
            );
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: (isSheetExport ? "Google Sheets 저장 오류: " : "BigQuery 호출 오류: ") + msg,
                },
              ],
            };
          }
        }

        function postToApp(payload) {
          if (frame.contentWindow) {
            frame.contentWindow.postMessage(payload, "*");
          }
        }

        async function simulateHostToolCall(name, args) {
          if (!initialized) return;
          postToApp({
            jsonrpc: "2.0",
            method: "ui/notifications/tool-input",
            params: { arguments: args },
          });
          const result = await executeTool(name, args);
          postToApp({
            jsonrpc: "2.0",
            method: "ui/notifications/tool-result",
            params: result,
          });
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
                hostInfo: { name: "GE-Local-Preview-Host", version: "2.0.0" },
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
            setStatus("연결됨 (실제 BigQuery)", false);
            appendLog("App → Host", "ui/notifications/initialized (연간 산업 결산 로드 시작)");
            await simulateHostToolCall("get_yearly_overview", {
              startYear: 2010,
              endYear: 2025,
              benchmarkYear: 2019,
            });
            return;
          }

          if (msg.method === "tools/call" && msg.id !== undefined) {
            const p = msg.params || {};
            const res = await executeTool(p.name, p.arguments || {});
            postToApp({
              jsonrpc: "2.0",
              id: msg.id,
              result: res,
            });
            return;
          }

          if (msg.method === "ui/open-link" && msg.id !== undefined) {
            const url = msg.params && msg.params.url;
            if (typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))) {
              window.open(url, "_blank", "noopener,noreferrer");
            }
            postToApp({
              jsonrpc: "2.0",
              id: msg.id,
              result: {},
            });
            return;
          }

          if (msg.method === "ui/notifications/size-changed") {
            const h = msg.params && msg.params.height;
            if (typeof h === "number" && h > 0) {
              frame.style.height = Math.max(560, Math.min(1200, h + 16)) + "px";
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
            simulateHostToolCall(toolName, args);
          });
        });

        document.getElementById("btn-custom-preset").addEventListener("click", () => {
          simulateHostToolCall("analyze_custom_boxoffice", {
            title: "2010~2025 연도별 평균 티켓가(객단가) 및 관객수 추이",
            description: "관람료 상승에 따른 객단가(빨간선)와 연간 총 관객수(막대)의 역설적 괴리를 16년간 추적합니다.",
            sql: "SELECT CAST(EXTRACT(YEAR FROM \`날짜\`) AS STRING) AS yr, SUM(\`관객수\`) AS total_audience, ROUND(SAFE_DIVIDE(SUM(\`매출액\`), SUM(\`관객수\`))) AS avg_ticket_price FROM \`{{TABLE}}\` WHERE \`날짜\` BETWEEN DATE(2010, 1, 1) AND DATE(2025, 12, 31) GROUP BY yr ORDER BY yr ASC LIMIT 20",
            chartType: "combo",
            xKey: "yr",
            series: [
              { key: "total_audience", label: "연간 총 관객수", type: "bar", yAxisId: "y" },
              { key: "avg_ticket_price", label: "평균 티켓가(객단가)", type: "line", yAxisId: "y1" },
            ],
          });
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
