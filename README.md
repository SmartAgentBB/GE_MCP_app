# 한국 일일 박스오피스(2024~2025) 시각화 MCP App

Google Cloud Run + BigQuery 기반의 무상태(Stateless) **Streamable HTTP MCP 서버**와, Gemini Enterprise 샌드박스 `iframe` 환경(CSP)에 최적화된 **단일 HTML 대시보드 위젯(`ui://boxoffice/dashboard`)** 프로젝트입니다.

## 아키텍처

```mermaid
flowchart LR
  User["Gemini Enterprise 사용자"] --> GE["Gemini Enterprise 호스트"]
  GE -->|"Streamable HTTP POST /mcp (IAM + Auth)"| CR["Cloud Run (Express + MCP SDK)"]
  CR -->|"파라미터 바인딩 SQL"| BQ["Google BigQuery (2024~2025 일일 박스오피스)"]
  CR -->|"ui://boxoffice/dashboard (단일 HTML)"| GE
  GE -->|"postMessage JSON-RPC (ext-apps)"| UI["샌드박스 iframe (React + Chart.js)"]
  UI -->|"app.callServerTool() 직접 갱신"| GE
```

## 제공되는 MCP 도구 (5종)

| 도구명 | 기능 요약 | UI 차트 및 인터랙션 |
| --- | --- | --- |
| `get_monthly_boxoffice` | 2024~2025 연·월별 관객수, 매출액, 상영 영화 수(`COUNT DISTINCT`), 한국/외국 영화 비중 집계 | 24~25 연속 추이 / 동월 비교(YoY) / 국적별 비중 + 기간 평균 가로 점선 |
| `get_top_movies` | 연도별(`2024` / `2025`) 관객수 또는 매출액 상위 20개 영화 조회 | 가로 막대 차트 + 막대 클릭 시 해당 영화의 주간 추이로 자동 드릴다운 |
| `get_weekly_movie_trend` | 최대 5개 영화의 주간 관객수 추이 비교 | 다중 라인 차트 (`개봉 0~12주차` ↔ `달력 주차` 정렬 전환, 영화 추가/제거) |
| `get_distributor_share` | 연도별 배급사 또는 장르별 상위 10개 + 기타 점유율 집계 | 도넛 차트 + 관객수·점유율·매출액·상영횟수 상세 테이블 |
| `analyze_custom_boxoffice` | 24개 전체 컬럼 기반 읽기 전용(`SELECT`/`WITH`) 동적 SQL 집계 및 시각화 | 막대/가로막대/라인/이중축 복합/도넛/테이블 + SQL 미리보기 (최대 1GB 스캔 제한) |

## 사전 준비 및 로컬 실행

### 1. 환경변수 설정
`.env.example`을 복사해 `.env` 파일을 만들고 실제 BigQuery 테이블 경로를 입력합니다. (`.env`는 `.gitignore`에 의해 Git 추적에서 제외됩니다.)

```bash
cp .env.example .env
```

### 2. 의존성 설치 및 빌드
```bash
npm install
npm run build
```

### 3. 로컬 BigQuery 인증 및 서버 실행
```bash
gcloud auth application-default login
npm start
```

- **로컬 UI 프리뷰 호스트:** `http://localhost:8080/preview` (`NODE_ENV=production`인 Cloud Run 환경에서는 자동 비활성화됩니다.)
- **MCP 엔드포인트:** `POST http://localhost:8080/mcp`
- **헬스 체크:** `GET http://localhost:8080/health`

## Cloud Run 배포 및 Gemini Enterprise 연결

1. **Cloud Run 배포 (`--no-allow-unauthenticated`로 외부 비인증 차단)**
   ```bash
   gcloud run deploy boxoffice-mcp-server \
     --source . \
     --region asia-northeast3 \
     --no-allow-unauthenticated \
     --min-instances 1 \
     --no-cpu-throttling \
     --set-env-vars BQ_TABLE_ID="프로젝트ID.데이터셋ID.테이블명"
   ```
   - Cloud Run 서비스 계정에 `roles/bigquery.dataViewer`, `roles/bigquery.jobUser` 권한을 부여하세요.
   - Gemini Enterprise 호출 주체에 `roles/run.invoker` 권한을 부여하세요.

2. **Gemini Enterprise 등록**
   - **Gemini Enterprise > Connected Data Stores > 데이터 스토어 만들기 > Custom MCP Server** 선택
   - 엔드포인트 URL에 `https://<배포된-cloud-run-url>/mcp` 등록
   - **Actions** 탭에서 5개 도구를 활성화합니다.
