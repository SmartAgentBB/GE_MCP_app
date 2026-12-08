# 한국 일일 박스오피스 인사이트 대시보드 (2010~2025) MCP App

Google Cloud Run + BigQuery 기반의 무상태(Stateless) **Streamable HTTP MCP 서버**와, Gemini Enterprise 샌드박스 `iframe` 환경(CSP)에 최적화된 **단일 HTML 대시보드 위젯(`ui://boxoffice/dashboard`)** 프로젝트입니다.

2010~2025년(16개년) 데이터 확장과 함께 영화산업 결산 기사·영진위(KOFIC) 리포트에서 중시하는 핵심 지표(정점 대비 회복률, 객단가 착시, 중박 영화 실종 및 Top 10 독식률, 성수기 공식 붕괴, 스크린 효율 격차, 개봉 2주차 드롭률·역주행)를 분석할 수 있도록 구성되어 있습니다.

## 아키텍처

![Korea Box Office MCP App Architecture](docs/architecture.png)

<details>
<summary>Mermaid 텍스트 다이어그램 보기</summary>

```mermaid
flowchart LR
  User["Gemini Enterprise 사용자"] --> GE["Gemini Enterprise 호스트"]
  GE -->|"Streamable HTTP POST /mcp (IAM + User OAuth)"| CR["Cloud Run (Express + MCP SDK)"]
  CR -->|"파티션 프루닝 BigQuery SQL (SA)"| BQ["Google BigQuery (2010~2025 일일 박스오피스)"]
  CR -->|"Sheets API v4 (User OAuth / SA)"| GS["Google Sheets (표 + 네이티브 차트)"]
  CR -->|"ui://boxoffice/dashboard (단일 HTML)"| GE
  GE -->|"postMessage JSON-RPC (ext-apps)"| UI["샌드박스 iframe (React + Chart.js)"]
  UI -->|"app.callServerTool() 직접 갱신/저장"| GE
```

</details>

## 제공되는 MCP 도구 (9종)

| 도구명 | 기능 요약 | UI 차트 및 인터랙션 |
| --- | --- | --- |
| `get_yearly_overview` | 2010~2025 연도별 관객/매출, 평균 티켓가(객단가), 체급별(1000만+/500~1000만/100~500만 중박/100만 미만) 양극화, Top 10 집중도, 기준연도(2019 정점) 대비 회복률 | 복합 차트(규모·객단가 / 중박 실종 / 국적 판도) + 막대 클릭 시 해당 연도 Top 20 드릴다운 |
| `get_monthly_boxoffice` | 2010~2025 기간 내 월별 관객/매출/상영작 수/객단가 및 비교 대상(2019 정점, 황금기 13~19 평균, 전년도) 동월 비교 | 36개월 초과 시 자동 이동평균 라인 전환 / 동월 비교 / 국적별 비중 / **연도×월 시즌성 히트맵(성수기 비중 분석)** |
| `get_top_movies` | 연도별(`2010`~`2025`) 또는 시대별(`ALL`, `GOLDEN`, `PANDEMIC`, `ENDEMIC`)·국적별 상위 20편, Top 10 독식률, 100만/천만 편수 | 가로 막대 차트(천만 영화 강조) + 상세 표(최대 스크린·회당 관객), 클릭 시 주간·드롭률 추이로 이동 |
| `search_movies` | 제목 부분 일치 검색 및 동명·리메이크 영화 구분용 개봉연도 토큰(`영화명 (YYYY)`) 반환 | 주간 비교 입력창 실시간 자동완성 드롭다운 |
| `get_weekly_movie_trend` | 최대 5편의 주간 관객·누적 S-커브·상영횟수 비교 및 개봉 2주차 드롭률·역주행 판별 | 시대별 비교 프리셋 + `개봉 1~12주차` ↔ `달력 주차` 정렬 + 드롭률·역주행 배지 카드 |
| `get_distributor_share` | 배급사·장르·대표국적·관람등급별 점유율 및 효율 격차(`관객점유% - 상영점유%`), 다년도(2010~2025) 점유율 추이 | 기간 스냅샷(도넛 + 효율 상세표) ↔ 다년도 100% 누적 막대/라인 전환 |
| `analyze_custom_boxoffice` | 24개 전체 컬럼 기반 읽기 전용(`SELECT`/`WITH`) 동적 SQL 집계 및 시각화 | 2010~2025 저널리즘 프리셋 6종 + 막대/가로막대/라인/복합/도넛/테이블 + SQL 미리보기 (최대 3GB 스캔 제한) |
| `export_to_google_sheet` | 현재 대시보드 테이블 및 화면 그래프를 Google Sheets(기존 시트 새 탭 추가 또는 새 시트 생성)에 저장 | 상단 **Google Sheets로 저장** 버튼 → 네이티브 시트 차트(복합·막대·가로막대·라인·도넛·히트맵 서식) 자동 생성 및 바로 열기 |
| `get_export_config` *(UI 전용)* | 서버에 기본 `GOOGLE_SPREADSHEET_ID`가 설정되어 있는지 확인 | 저장 패널 입력 안내 표시 |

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

### 3. 로컬 BigQuery & Google Sheets 인증 및 서버 실행
Google 보안 정책상 기본 `gcloud` 공용 클라이언트에서는 `spreadsheets` 스코프가 차단되므로, 로컬 테스트 시에는 **서비스 계정 가장(Service Account Impersonation)** 또는 직접 생성한 OAuth 클라이언트(`--client-id-file`) 사용을 권장합니다.

```bash
# 1) BigQuery 기본 인증 또는 서비스 계정 가장 로그인
gcloud iam service-accounts add-iam-policy-binding boxoffice-mcp-sa@프로젝트ID.iam.gserviceaccount.com \
  --project=프로젝트ID --member="user:본인이메일" --role="roles/iam.serviceAccountTokenCreator"
gcloud auth application-default login --impersonate-service-account=boxoffice-mcp-sa@프로젝트ID.iam.gserviceaccount.com

# 2) 프로젝트에서 Google Sheets API 활성화
gcloud services enable sheets.googleapis.com --project=프로젝트ID

npm start
```

- **로컬 UI 프리뷰 호스트:** `http://localhost:8080/preview` (`NODE_ENV=production`인 Cloud Run 환경에서는 자동 비활성화됩니다. 실제 BigQuery 조회 및 상단 OAuth Access Token 입력란으로 Gemini Enterprise 3LO 저장 동작까지 로컬 검증 가능)
- **MCP 엔드포인트:** `POST http://localhost:8080/mcp`
- **헬스 체크:** `GET http://localhost:8080/health`

## Google Sheets 저장 및 차트 구현 안내

위젯 우측 상단의 **Google Sheets로 저장** 버튼을 누르면 현재 화면의 데이터 표와 함께 보고 있는 그래프가 Google Sheets 네이티브 차트로 자동 변환되어 저장됩니다.

| 대시보드 화면/모드 | Google Sheets 구현 방식 |
| --- | --- |
| 연간 결산(규모·객단가 / 양극화) | 누적 막대 + 보조축 라인 **COMBO 차트** |
| 연간 결산(국적별) / 배급사 다년도 추이(%) | 누적 세로 막대 **COLUMN 차트** |
| 월별 추이 / 동월 비교 | 막대 + 평균/이동평균선 **COMBO** 또는 **LINE 차트** |
| 월별 시즌성 히트맵 | 셀 **조건부 서식(색상 그라데이션)** + 성수기 비중 막대 차트 |
| 흥행 Top 20 / 자유 분석 가로 막대 | 가로 막대 **BAR 차트** |
| 주간·드롭률 추이 / 자유 분석 라인 | 다중 **LINE 차트** (+ 요약 표) |
| 배급사·장르 스냅샷 / 자유 분석 도넛 | **DOUGHNUT 차트** |

> **Cloud Run 서비스 계정(SA) 폴백 시 안내:**  
> 사용자 OAuth 2.0 연동 없이 서버 서비스 계정으로 저장할 때는 개인 Google Drive 용량이 `0GB`이므로, 미리 만든 Google Sheets를 서비스 계정에 **편집자(Editor)** 로 공유하고 UI에 시트 URL을 입력하거나 `GOOGLE_SPREADSHEET_ID`를 설정하세요.

## Gemini Enterprise 사용자별 Google OAuth 2.0 (3LO) 설정

배포 후 Gemini Enterprise에 로그인한 **각 사용자 본인의 Google Drive에 새 스프레드시트를 직접 생성**하려면 OAuth 2.0(3LO)을 연결합니다.  
서버는 **이중 헤더** 구조를 사용합니다:
- `X-Serverless-Authorization`: Cloud Run IAM(`roles/run.invoker`) 검증용 *(Cloud Run이 검증 후 제거)*
- `Authorization: Bearer <사용자_OAuth_토큰>`: `export_to_google_sheet` 호출 시 사용자 본인 계정으로 Google Sheets API 실행 *(BigQuery 조회는 계속 Cloud Run 서비스 계정 권한으로 수행)*

1. **OAuth 동의 화면 및 클라이언트 ID 생성 (GCP 콘솔 > API 및 서비스)**
   - **OAuth 동의 화면**: 조직 내부 전용이면 **내부(Internal)** 선택(외부 앱 심사 불필요), 스코프에 `https://www.googleapis.com/auth/spreadsheets` 및 `https://www.googleapis.com/auth/drive.file` 추가
   - **OAuth 클라이언트 ID(웹 애플리케이션)**: 승인된 리디렉션 URI에 아래 Gemini Enterprise 표준 URI 등록
     - `https://vertexaisearch.cloud.google.com/oauth-redirect`
     - `https://vertexaisearch.cloud.google.com/static/oauth/oauth.html`
2. **Gemini Enterprise Custom MCP Server에 OAuth 2.0 등록** *(기존 커넥터 상단 `다시 인증` → `인증 업데이트`에서 수정 가능)*
   - Authorization URL: `https://accounts.google.com/o/oauth2/v2/auth`
   - Authorization URL Parameters: `&access_type=offline&prompt=consent`
   - Token URL: `https://oauth2.googleapis.com/token`
   - Scopes: `https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file`
   - `Use HTTP Basic Authentication` 체크 해제 권장, Client ID / Client Secret 입력 (Workspace 조직에서 서드파티 앱 제한 시 관리 콘솔에서 해당 Client ID를 신뢰할 수 있는 앱으로 허용)
   - *(엄격한 운영 환경에서는 Cloud Run 환경변수에 `REQUIRE_USER_OAUTH=true`를 설정해 사용자 OAuth 토큰 없는 서비스 계정 폴백 저장을 원천 차단할 수 있습니다.)*

## Cloud Run 배포 및 Gemini Enterprise 연결

1. **Cloud Run 배포 (`--no-allow-unauthenticated`로 외부 비인증 차단)**
   ```bash
   gcloud run deploy boxoffice-mcp-server \
     --source . \
     --region asia-northeast3 \
     --no-allow-unauthenticated \
     --min-instances 1 \
     --no-cpu-throttling \
     --set-env-vars BQ_TABLE_ID="프로젝트ID.데이터셋ID.테이블명",GOOGLE_SPREADSHEET_ID="선택_기본_시트_ID"
   ```
   - Cloud Run 서비스 계정에 `roles/bigquery.dataViewer`, `roles/bigquery.jobUser` 권한을 부여하세요.
   - Gemini Enterprise 호출 주체에 `roles/run.invoker` 권한을 부여하세요.

2. **Gemini Enterprise 등록**
   - **Gemini Enterprise > Connected Data Stores > 데이터 스토어 만들기 > Custom MCP Server** 선택
   - 엔드포인트 URL에 `https://<배포된-cloud-run-url>/mcp` 등록
   - **Actions** 탭에서 도구를 모두 활성화합니다 (`get_yearly_overview`, `get_monthly_boxoffice`, `get_top_movies`, `search_movies`, `get_weekly_movie_trend`, `get_distributor_share`, `analyze_custom_boxoffice`, `export_to_google_sheet`).

## 사용자 추가 및 접근 권한 설정

Gemini Enterprise 앱은 **라이선스 할당(사용자 관리)**과 **GCP 프로젝트 IAM 권한**이 별개로 동작합니다. 사용자 관리에서 사용자를 추가한 뒤 프로젝트 IAM 역할까지 부여해야 `403 WidgetService.LookupWidgetConfig: The caller does not have permission` 오류 없이 앱에 접속할 수 있습니다.

1. **Gemini Enterprise 라이선스 할당**
   - Gemini Enterprise **사용자 관리**에서 사용할 사용자 계정(또는 그룹)을 추가합니다.
2. **GCP 프로젝트 IAM 역할 부여 (`roles/discoveryengine.user` 또는 `roles/discoveryengine.agentspaceUser`)**
   - **CLI(`gcloud`)로 부여:**
     ```bash
     gcloud projects add-iam-policy-binding <프로젝트ID> \
       --member="user:<사용자이메일>" \
       --role="roles/discoveryengine.user"
     ```
     *(여러 명에게 일괄 부여할 때는 `group:<그룹이메일>`을 사용하거나, 최소 권한인 `roles/discoveryengine.agentspaceUser`를 지정할 수 있습니다.)*
   - **GCP 콘솔에서 부여:** **IAM 및 관리자 > IAM > 액세스 권한 부여** → 새 주 구성원에 사용자 이메일 입력 → 역할에서 **Discovery Engine 사용자**(`roles/discoveryengine.user`) 또는 **Gemini Enterprise 사용자**(`roles/discoveryengine.agentspaceUser`) 선택 후 저장 *(적용까지 1~2분 소요)*
3. **추가 사용자 이용 시 권한 안내**
   - **BigQuery 조회:** Cloud Run 서비스 계정 권한으로 실행되므로 일반 사용자에게 BigQuery IAM 권한을 따로 부여할 필요가 없습니다.
   - **Google Sheets 저장 (OAuth 2.0):** OAuth 동의 화면이 **내부(Internal)** 로 설정되어 있으면 같은 조직 사용자는 최초 1회 동의 후 본인 Google Drive에 시트를 생성할 수 있습니다. *(외부/테스트 상태인 경우 OAuth 동의 화면의 테스트 사용자 목록에 해당 이메일을 추가하세요.)*
