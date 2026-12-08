import type {
  CustomAnalysisPayload,
  CustomChartType,
  DistributorSharePayload,
  MonthlyBoxofficePayload,
  MonthlyBoxofficeRow,
  MonthlyDisplayMode,
  MonthlyMetricOption,
  ShareGroupByOption,
  SheetChartKind,
  SheetChartSeriesSpec,
  SheetChartSpec,
  SheetExportSpec,
  SheetNumberFormatKind,
  TopMoviesPayload,
  WeeklyMovieTrendPayload,
  WeeklyTrendRow,
  YearlyOverviewPayload,
} from "../../types";
import {
  computeMonthlyAverage,
  computeMovingAverage,
  getMonthlyForeignValue,
  getMonthlyKoreanValue,
  getMonthlyMetricLabel,
  getMonthlyMetricValue,
} from "./monthlyMetrics";

const LINE_COLORS = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed"];
const SHARE_COLORS = [
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
];

function pct(part: number, total: number): number {
  return total > 0 ? Number(((part / total) * 100).toFixed(1)) : 0;
}

export function describeChartKindKo(chart?: SheetChartSpec): string {
  if (!chart || chart.kind === "NONE") {
    return "표 전용 (차트 없음)";
  }
  switch (chart.kind) {
    case "COMBO":
      return "복합 차트 (막대 + 선)";
    case "COLUMN":
      return chart.stackedType === "STACKED" ? "누적 세로 막대 차트" : "세로 막대 차트";
    case "BAR":
      return "가로 막대 차트";
    case "LINE":
      return "라인 차트";
    case "DOUGHNUT":
      return "도넛 차트";
    case "PIE":
      return "원형 차트";
    case "HEATMAP":
      return "히트맵 색상 서식 + 성수기 비중 차트";
  }
}

export function buildYearlySheetSpec(
  data: YearlyOverviewPayload,
  opts: {
    mode: "scale" | "tiers" | "nationality";
    asPercent: boolean;
    tierOverlay: "mid_count" | "top10_share";
  }
): SheetExportSpec {
  const rows = [...data.rows].sort((a, b) => a.year - b.year);
  const { mode, asPercent, tierOverlay } = opts;
  const rangeLabel = `${data.startYear}~${data.endYear}`;

  if (mode === "scale") {
    const hasBenchmark = Boolean(data.benchmarkRow && data.benchmarkRow.total_audience > 0);
    const benchmarkVal = data.benchmarkRow?.total_audience ?? 0;

    const headers = [
      "연도",
      "한국영화 관객수",
      "외국영화 관객수",
      "평균 티켓가(원)",
      ...(hasBenchmark ? [`${data.benchmarkYear}년 기준선`] : []),
      "총 관객수",
      "총 매출액(원)",
      "상영 편수",
      "중박(100~500만) 편수",
      "Top10 독식률(%)",
    ];

    const columnFormats: SheetNumberFormatKind[] = [
      "text",
      "integer",
      "integer",
      "currency",
      ...(hasBenchmark ? (["integer"] as const) : []),
      "integer",
      "currency",
      "integer",
      "integer",
      "percent_point",
    ];

    const tableRows = rows.map((r) => [
      `${r.year}년`,
      r.korean_audience,
      r.total_audience - r.korean_audience,
      r.avg_ticket_price,
      ...(hasBenchmark ? [benchmarkVal] : []),
      r.total_audience,
      r.total_sales,
      r.movie_count,
      r.tier_mid_count,
      r.top10_share,
    ]);

    const series: SheetChartSeriesSpec[] = [
      {
        columnIndex: 1,
        label: "한국영화 관객수",
        seriesType: "COLUMN",
        targetAxis: "LEFT_AXIS",
        colorHex: "#2563eb",
      },
      {
        columnIndex: 2,
        label: "외국영화 관객수",
        seriesType: "COLUMN",
        targetAxis: "LEFT_AXIS",
        colorHex: "#94a3b8",
      },
      {
        columnIndex: 3,
        label: "평균 티켓가(객단가)",
        seriesType: "LINE",
        targetAxis: "RIGHT_AXIS",
        colorHex: "#e11d48",
      },
    ];

    if (hasBenchmark) {
      series.push({
        columnIndex: 4,
        label: `${data.benchmarkYear}년 기준선`,
        seriesType: "LINE",
        targetAxis: "LEFT_AXIS",
        colorHex: "#0f766e",
        dashed: true,
      });
    }

    return {
      title: `연간 산업 결산 (${rangeLabel}) - 시장 규모 및 객단가`,
      sheetName: `연간결산_규모_${rangeLabel}`,
      headers,
      rows: tableRows,
      columnFormats,
      chart: {
        kind: "COMBO",
        title: `${rangeLabel} 연도별 한국·외국영화 관객수 및 평균 티켓가`,
        stackedType: "STACKED",
        domainColumnIndex: 0,
        xAxisTitle: "연도",
        leftAxisTitle: "관객수 (명)",
        rightAxisTitle: "평균 티켓가 (원)",
        series,
      },
    };
  }

  if (mode === "tiers") {
    const overlayLabel =
      tierOverlay === "mid_count" ? "중박(100~500만) 편수" : "Top 10 관객 독식률(%)";
    const headers = [
      "연도",
      "1,000만+ (초대형)",
      "500~1,000만 (대작)",
      "100~500만 (중박·허리)",
      "100만 미만 (소규모)",
      overlayLabel,
      "총 관객수",
    ];
    const unitFormat: SheetNumberFormatKind = asPercent ? "percent_point" : "integer";
    const overlayFormat: SheetNumberFormatKind =
      tierOverlay === "mid_count" ? "integer" : "percent_point";

    const tableRows = rows.map((r) => [
      `${r.year}년`,
      asPercent ? pct(r.tier_10m_aud, r.total_audience) : r.tier_10m_aud,
      asPercent ? pct(r.tier_5m_aud, r.total_audience) : r.tier_5m_aud,
      asPercent ? pct(r.tier_mid_aud, r.total_audience) : r.tier_mid_aud,
      asPercent ? pct(r.tier_small_aud, r.total_audience) : r.tier_small_aud,
      tierOverlay === "mid_count" ? r.tier_mid_count : r.top10_share,
      r.total_audience,
    ]);

    return {
      title: `연간 산업 결산 (${rangeLabel}) - 흥행 양극화 및 중박 실종`,
      sheetName: `연간결산_양극화_${rangeLabel}`,
      headers,
      rows: tableRows,
      columnFormats: ["text", unitFormat, unitFormat, unitFormat, unitFormat, overlayFormat, "integer"],
      chart: {
        kind: "COMBO",
        title: `${rangeLabel} 흥행 체급별 분포 및 ${overlayLabel}`,
        stackedType: "STACKED",
        domainColumnIndex: 0,
        xAxisTitle: "연도",
        leftAxisTitle: asPercent ? "관객 비중 (%)" : "관객수 (명)",
        rightAxisTitle: overlayLabel,
        series: [
          {
            columnIndex: 1,
            label: "1,000만+ (초대형)",
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#e11d48",
          },
          {
            columnIndex: 2,
            label: "500~1,000만 (대작)",
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#f59e0b",
          },
          {
            columnIndex: 3,
            label: "100~500만 (중박·허리)",
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#10b981",
          },
          {
            columnIndex: 4,
            label: "100만 미만 (소규모)",
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#94a3b8",
          },
          {
            columnIndex: 5,
            label: overlayLabel,
            seriesType: "LINE",
            targetAxis: "RIGHT_AXIS",
            colorHex: "#1d4ed8",
          },
        ],
      },
    };
  }

  // nationality
  const unitFormat: SheetNumberFormatKind = asPercent ? "percent_point" : "integer";
  const tableRows = rows.map((r) => [
    `${r.year}년`,
    asPercent ? pct(r.korean_audience, r.total_audience) : r.korean_audience,
    asPercent ? pct(r.us_audience, r.total_audience) : r.us_audience,
    asPercent ? pct(r.jp_audience, r.total_audience) : r.jp_audience,
    asPercent ? pct(r.other_audience, r.total_audience) : r.other_audience,
    r.total_audience,
  ]);

  return {
    title: `연간 산업 결산 (${rangeLabel}) - 국적별 판도 변화`,
    sheetName: `연간결산_국적_${rangeLabel}`,
    headers: ["연도", "한국", "미국", "일본", "기타 국가", "총 관객수"],
    rows: tableRows,
    columnFormats: ["text", unitFormat, unitFormat, unitFormat, unitFormat, "integer"],
    chart: {
      kind: "COLUMN",
      title: `${rangeLabel} 대표국적별 관객 판도 변화`,
      stackedType: "STACKED",
      domainColumnIndex: 0,
      xAxisTitle: "연도",
      leftAxisTitle: asPercent ? "관객 비중 (%)" : "관객수 (명)",
      series: [
        { columnIndex: 1, label: "한국", colorHex: "#2563eb" },
        { columnIndex: 2, label: "미국", colorHex: "#ef4444" },
        { columnIndex: 3, label: "일본", colorHex: "#f59e0b" },
        { columnIndex: 4, label: "기타 국가", colorHex: "#94a3b8" },
      ],
    },
  };
}

function getMonthlyMetricFormat(metric: MonthlyMetricOption): SheetNumberFormatKind {
  if (metric === "sales" || metric === "atp") return "currency";
  return "integer";
}

export function buildMonthlySheetSpec(
  data: MonthlyBoxofficePayload,
  opts: {
    metric: MonthlyMetricOption;
    displayMode: MonthlyDisplayMode;
    baseYear: number;
  }
): SheetExportSpec {
  const { metric, displayMode, baseYear } = opts;
  const sortedRows = [...data.rows].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );
  const rowByYearMonth = new Map<string, MonthlyBoxofficeRow>();
  for (const r of sortedRows) {
    rowByYearMonth.set(`${r.year}-${r.month}`, r);
  }
  const yearsInRows = Array.from(new Set(sortedRows.map((r) => r.year))).sort((a, b) => a - b);
  const metricLabel = getMonthlyMetricLabel(metric);
  const metricFmt = getMonthlyMetricFormat(metric);
  const rangeLabel = `${data.startYear}~${data.endYear}`;
  const isLongTimeline = sortedRows.length > 36;

  if (displayMode === "timeline") {
    const values = sortedRows.map((r) => getMonthlyMetricValue(r, metric));
    const avgVal = computeMonthlyAverage(values);
    const ma12 = computeMovingAverage(values, 12);

    const headers = [
      "기간",
      `월별 ${metricLabel}`,
      isLongTimeline ? "12개월 이동평균선" : "기간 월평균",
      `한국영화 ${metricLabel}`,
      `외국영화 ${metricLabel}`,
    ];

    const tableRows = sortedRows.map((r, idx) => [
      yearsInRows.length > 1
        ? `${r.year}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`,
      values[idx],
      isLongTimeline ? ma12[idx] : avgVal,
      getMonthlyKoreanValue(r, metric),
      getMonthlyForeignValue(r, metric),
    ]);

    return {
      title: `월별 박스오피스 추이 (${rangeLabel}) - ${metricLabel}`,
      sheetName: `월별추이_${rangeLabel}`,
      headers,
      rows: tableRows,
      columnFormats: ["text", metricFmt, metricFmt, metricFmt, metricFmt],
      chart: isLongTimeline
        ? {
            kind: "LINE",
            title: `${rangeLabel} 월별 ${metricLabel} 및 12개월 이동평균선`,
            domainColumnIndex: 0,
            xAxisTitle: "기간",
            leftAxisTitle: metricLabel,
            series: [
              { columnIndex: 1, label: `월별 ${metricLabel}`, colorHex: "#2563eb" },
              { columnIndex: 2, label: "12개월 이동평균선", colorHex: "#e11d48", dashed: true },
            ],
          }
        : {
            kind: "COMBO",
            title: `${rangeLabel} 월별 ${metricLabel} 및 기간 월평균`,
            stackedType: "NOT_STACKED",
            domainColumnIndex: 0,
            xAxisTitle: "기간",
            leftAxisTitle: metricLabel,
            series: [
              {
                columnIndex: 1,
                label: `월별 ${metricLabel}`,
                seriesType: "COLUMN",
                targetAxis: "LEFT_AXIS",
                colorHex: "#2563eb",
              },
              {
                columnIndex: 2,
                label: "기간 월평균",
                seriesType: "LINE",
                targetAxis: "LEFT_AXIS",
                colorHex: "#334155",
                dashed: true,
              },
            ],
          },
    };
  }

  if (displayMode === "yoy") {
    const monthNumbers = Array.from({ length: 12 }, (_, i) => i + 1);
    const effectiveBaseYear = yearsInRows.includes(baseYear)
      ? baseYear
      : yearsInRows[yearsInRows.length - 1] ?? data.endYear;
    const baseVals = monthNumbers.map((m) =>
      getMonthlyMetricValue(rowByYearMonth.get(`${effectiveBaseYear}-${m}`), metric)
    );
    const compareRows = data.compareRows ?? [];
    const compareByMonth = new Map(compareRows.map((r) => [r.month, r]));
    const compareLabel = compareRows[0]?.label ?? `${data.compareTarget}`;
    const compareVals = monthNumbers.map((m) =>
      getMonthlyMetricValue(compareByMonth.get(m), metric)
    );
    const avgBase = computeMonthlyAverage(baseVals);
    const avgCompare = computeMonthlyAverage(compareVals);

    const headers = [
      "월",
      `${effectiveBaseYear}년 ${metricLabel}`,
      `${compareLabel} ${metricLabel}`,
      `${effectiveBaseYear} 월평균`,
      `${compareLabel} 월평균`,
    ];

    const tableRows = monthNumbers.map((m, idx) => [
      `${m}월`,
      baseVals[idx],
      compareVals[idx],
      avgBase,
      avgCompare,
    ]);

    return {
      title: `월별 동월 비교 (${effectiveBaseYear}년 vs ${compareLabel}) - ${metricLabel}`,
      sheetName: `동월비교_${effectiveBaseYear}_vs_${compareLabel}`,
      headers,
      rows: tableRows,
      columnFormats: ["text", metricFmt, metricFmt, metricFmt, metricFmt],
      chart: {
        kind: "COMBO",
        title: `${effectiveBaseYear}년 vs ${compareLabel} 월별 ${metricLabel} 비교`,
        stackedType: "NOT_STACKED",
        domainColumnIndex: 0,
        xAxisTitle: "월",
        leftAxisTitle: metricLabel,
        series: [
          {
            columnIndex: 1,
            label: `${effectiveBaseYear}년 ${metricLabel}`,
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#2563eb",
          },
          {
            columnIndex: 2,
            label: `${compareLabel} ${metricLabel}`,
            seriesType: "COLUMN",
            targetAxis: "LEFT_AXIS",
            colorHex: "#f43f5e",
          },
          {
            columnIndex: 3,
            label: `${effectiveBaseYear} 월평균`,
            seriesType: "LINE",
            targetAxis: "LEFT_AXIS",
            colorHex: "#1d4ed8",
            dashed: true,
          },
          {
            columnIndex: 4,
            label: `${compareLabel} 월평균`,
            seriesType: "LINE",
            targetAxis: "LEFT_AXIS",
            colorHex: "#be123c",
            dashed: true,
          },
        ],
      },
    };
  }

  if (displayMode === "origin") {
    const headers = ["기간", `한국영화 ${metricLabel}`, `외국영화 ${metricLabel}`];
    const tableRows = sortedRows.map((r) => [
      yearsInRows.length > 1
        ? `${r.year}.${String(r.month).padStart(2, "0")}`
        : `${r.month}월`,
      getMonthlyKoreanValue(r, metric),
      getMonthlyForeignValue(r, metric),
    ]);

    const useLine = metric === "atp" || isLongTimeline;

    return {
      title: `월별 한국·외국영화 비중 (${rangeLabel}) - ${metricLabel}`,
      sheetName: `월별국적비중_${rangeLabel}`,
      headers,
      rows: tableRows,
      columnFormats: ["text", metricFmt, metricFmt],
      chart: {
        kind: useLine ? "LINE" : "COLUMN",
        title: `${rangeLabel} 한국영화 vs 외국영화 ${metricLabel}`,
        stackedType: useLine ? undefined : "STACKED",
        domainColumnIndex: 0,
        xAxisTitle: "기간",
        leftAxisTitle: metricLabel,
        series: [
          { columnIndex: 1, label: `한국영화 ${metricLabel}`, colorHex: "#10b981" },
          { columnIndex: 2, label: `외국영화 ${metricLabel}`, colorHex: "#f59e0b" },
        ],
      },
    };
  }

  // heatmap
  const yearsDesc = [...yearsInRows].sort((a, b) => b - a);
  const monthNumbers = Array.from({ length: 12 }, (_, i) => i + 1);
  const headers = ["연도", ...monthNumbers.map((m) => `${m}월`), "성수기 비중(%)"];
  const columnFormats: SheetNumberFormatKind[] = [
    "text",
    ...monthNumbers.map(() => metricFmt),
    "percent_point",
  ];

  const tableRows = yearsDesc.map((yr) => {
    const yrRows = sortedRows.filter((r) => r.year === yr);
    const totalYr = yrRows.reduce((s, r) => s + r.total_audience, 0);
    const peakAud = yrRows
      .filter((r) => [1, 7, 8, 12].includes(r.month))
      .reduce((s, r) => s + r.total_audience, 0);
    const peakPct = totalYr > 0 ? Number(((peakAud / totalYr) * 100).toFixed(1)) : 0;

    return [
      `${yr}년`,
      ...monthNumbers.map((m) =>
        getMonthlyMetricValue(rowByYearMonth.get(`${yr}-${m}`), metric)
      ),
      peakPct,
    ];
  });

  const heatmapColor =
    metric === "sales" ? "#6366f1" : metric === "atp" ? "#e11d48" : "#2563eb";

  return {
    title: `연도×월 시즌성 히트맵 (${rangeLabel}) - ${metricLabel}`,
    sheetName: `시즌성히트맵_${rangeLabel}`,
    headers,
    rows: tableRows,
    columnFormats,
    chart: {
      kind: "HEATMAP",
      title: `${rangeLabel} 연도별 성수기(7~8·12~1월) 관객 비중(%)`,
      domainColumnIndex: 0,
      xAxisTitle: "연도",
      leftAxisTitle: "성수기 비중 (%)",
      heatmapRange: {
        startCol: 1,
        endCol: 13,
        colorHex: heatmapColor,
      },
      series: [{ columnIndex: 13, label: "성수기 비중(%)", colorHex: "#dc2626" }],
    },
  };
}

export function buildTopMoviesSheetSpec(data: TopMoviesPayload): SheetExportSpec {
  const isAudience = data.metric === "audience";
  const metricLabel = isAudience ? "관객수" : "매출액";

  const headers = [
    "영화명",
    `${data.scopeLabel} ${metricLabel}`,
    "순위",
    "개봉일",
    "국적",
    "배급사",
    "기간 관객수",
    "기간 매출액(원)",
    "점유율(%)",
    "최대 스크린",
    "회당 관객",
    "총 누적관객수",
  ];

  const columnFormats: SheetNumberFormatKind[] = [
    "text",
    isAudience ? "integer" : "currency",
    "integer",
    "text",
    "text",
    "text",
    "integer",
    "currency",
    "percent_point",
    "integer",
    "decimal",
    "integer",
  ];

  const tableRows = data.rows.map((r, idx) => [
    `${idx + 1}. ${r.display_name}`,
    isAudience ? r.year_audience : r.year_sales,
    idx + 1,
    r.release_date ?? "-",
    r.country ?? "-",
    r.distributor ?? "-",
    r.year_audience,
    r.year_sales,
    r.audience_share,
    r.max_screens,
    r.audience_per_screening,
    r.cumulative_audience,
  ]);

  return {
    title: `${data.scopeLabel} 흥행 Top ${data.rows.length} (${metricLabel} 기준)`,
    sheetName: `Top20_${data.scope}`,
    headers,
    rows: tableRows,
    columnFormats,
    chart: {
      kind: "BAR",
      title: `${data.scopeLabel} 흥행 Top ${data.rows.length} (${metricLabel})`,
      domainColumnIndex: 0,
      xAxisTitle: "영화명",
      leftAxisTitle: isAudience ? "관객수 (명)" : "매출액 (원)",
      series: [
        {
          columnIndex: 1,
          label: `${data.scopeLabel} ${metricLabel}`,
          colorHex: isAudience ? "#10b981" : "#6366f1",
        },
      ],
    },
  };
}

export function buildWeeklySheetSpec(
  data: WeeklyMovieTrendPayload,
  opts: { yMetric: "weekly_audience" | "run_cumulative_audience" | "weekly_screenings" }
): SheetExportSpec {
  const { yMetric } = opts;
  const rawWeekKeys = Array.from(new Set(data.rows.map((r) => String(r.week_key))));
  const sortedWeekKeys =
    data.alignMode === "release_week"
      ? rawWeekKeys.sort((a, b) => Number(a) - Number(b))
      : rawWeekKeys.sort((a, b) => a.localeCompare(b));

  const yMetricLabel =
    yMetric === "run_cumulative_audience"
      ? "누적 관객수"
      : yMetric === "weekly_screenings"
        ? "주간 상영횟수"
        : "주간 관객수";

  const headers = ["주차", ...data.movies];
  const columnFormats: SheetNumberFormatKind[] = ["text", ...data.movies.map(() => "integer" as const)];
  const rowByMovieWeek = new Map<string, WeeklyTrendRow>();
  for (const r of data.rows) {
    rowByMovieWeek.set(`${r.movie_name}\0${String(r.week_key)}`, r);
  }

  const tableRows = sortedWeekKeys.map((wk) => {
    const label = data.alignMode === "release_week" ? `개봉 ${Number(wk) + 1}주차` : wk;
    const movieVals = data.movies.map((movie) => {
      const match = rowByMovieWeek.get(`${movie}\0${wk}`);
      if (!match) return null;
      if (yMetric === "run_cumulative_audience") return match.run_cumulative_audience;
      if (yMetric === "weekly_screenings") return match.weekly_screenings;
      return match.weekly_audience;
    });
    return [label, ...movieVals];
  });

  const series: SheetChartSeriesSpec[] = data.movies.map((movie, idx) => ({
    columnIndex: idx + 1,
    label: movie,
    colorHex: LINE_COLORS[idx % LINE_COLORS.length],
  }));

  const extraSection =
    data.summaries && data.summaries.length > 0
      ? {
          title: "영화별 흥행 요약 및 2주차 드롭률",
          headers: [
            "영화명",
            "개봉일",
            "국적",
            "배급사",
            "총 관객수",
            "최대 스크린",
            "2주차 증감(%)",
            "피크 주차",
            "입소문·역주행",
          ],
          rows: data.summaries.map((s) => [
            s.movie_name,
            s.release_date ?? "-",
            s.country ?? "-",
            s.distributor ?? "-",
            s.total_audience,
            s.max_screens,
            s.drop_rate_w2,
            s.peak_week,
            s.is_reverse_run ? "예" : "아니오",
          ]),
        }
      : undefined;

  return {
    title: `영화별 주간 추이 비교 (${yMetricLabel})`,
    sheetName: `주간추이_${data.alignMode === "release_week" ? "개봉주차" : "달력주차"}`,
    headers,
    rows: tableRows,
    columnFormats,
    chart: {
      kind: "LINE",
      title: `${data.movies.join(", ")} - ${yMetricLabel}`,
      domainColumnIndex: 0,
      xAxisTitle: data.alignMode === "release_week" ? "개봉 주차" : "달력 주차",
      leftAxisTitle: yMetricLabel,
      series,
    },
    extraSection,
  };
}

const GROUP_LABELS: Record<ShareGroupByOption, string> = {
  distributor: "배급사",
  genre: "장르",
  country: "대표국적",
  rating: "관람등급",
};

export function buildShareSheetSpec(
  data: DistributorSharePayload,
  opts: { trendMetric: "share" | "audience" }
): SheetExportSpec {
  const groupLabel = GROUP_LABELS[data.groupBy];

  if (data.mode === "snapshot") {
    const headers = [
      groupLabel,
      "관객수",
      "편수",
      "관객 점유율(%)",
      "상영 점유율(%)",
      "효율 격차(%p)",
      "회당 관객",
      "객단가(원)",
    ];
    const columnFormats: SheetNumberFormatKind[] = [
      "text",
      "integer",
      "integer",
      "percent_point",
      "percent_point",
      "decimal",
      "decimal",
      "currency",
    ];
    const tableRows = data.rows.map((r) => [
      r.name,
      r.total_audience,
      r.movie_count,
      r.audience_share,
      r.screening_share,
      r.efficiency_gap,
      r.total_screenings > 0 ? Number((r.total_audience / r.total_screenings).toFixed(1)) : 0,
      r.avg_ticket_price,
    ]);

    return {
      title: `${data.scopeLabel} ${groupLabel}별 점유율 및 상영 효율`,
      sheetName: `${groupLabel}점유율_${data.scope}`,
      headers,
      rows: tableRows,
      columnFormats,
      chart: {
        kind: "DOUGHNUT",
        title: `${data.scopeLabel} ${groupLabel}별 관객 점유율`,
        domainColumnIndex: 0,
        series: [{ columnIndex: 1, label: `${groupLabel}별 관객수` }],
      },
    };
  }

  // trend mode
  const trendSeries = data.trendSeries ?? [];
  const trendRows = data.trendRows ?? [];
  const isShare = opts.trendMetric === "share";

  const headers = ["연도", ...trendSeries];
  const valFmt: SheetNumberFormatKind = isShare ? "percent_point" : "integer";
  const columnFormats: SheetNumberFormatKind[] = ["text", ...trendSeries.map(() => valFmt)];

  const tableRows = trendRows.map((r) => [
    `${r.year}년`,
    ...trendSeries.map((name) => (isShare ? r.shares[name] ?? 0 : r.audiences[name] ?? 0)),
  ]);

  const chartSeries: SheetChartSeriesSpec[] = trendSeries.map((name, idx) => ({
    columnIndex: idx + 1,
    label: name,
    colorHex: SHARE_COLORS[idx % SHARE_COLORS.length],
  }));

  const extraSection =
    data.rows.length > 0
      ? {
          title: `${data.scopeLabel} ${groupLabel}별 누적 상세`,
          headers: [
            `${groupLabel} (기간 누적)`,
            "편수",
            "관객수",
            "관객 점유율(%)",
            "상영 점유율(%)",
            "효율 격차(%p)",
            "회당 관객",
          ],
          rows: data.rows.map((r) => [
            r.name,
            r.movie_count,
            r.total_audience,
            r.audience_share,
            r.screening_share,
            r.efficiency_gap,
            r.total_screenings > 0 ? Number((r.total_audience / r.total_screenings).toFixed(1)) : 0,
          ]),
        }
      : undefined;

  return {
    title: `${data.startYear}~${data.endYear} ${groupLabel}별 ${isShare ? "점유율(%)" : "관객수"} 장기 추이`,
    sheetName: `${groupLabel}추이_${data.startYear}_${data.endYear}`,
    headers,
    rows: tableRows,
    columnFormats,
    chart: {
      kind: isShare ? "COLUMN" : "LINE",
      title: `${data.startYear}~${data.endYear} ${groupLabel}별 ${isShare ? "점유율(%)" : "관객수"} 추이`,
      stackedType: isShare ? "STACKED" : undefined,
      domainColumnIndex: 0,
      xAxisTitle: "연도",
      leftAxisTitle: isShare ? "관객 점유율 (%)" : "관객수 (명)",
      series: chartSeries,
    },
    extraSection,
  };
}

function inferCustomColumnFormat(
  label: string,
  colKey: string,
  rows: Array<Record<string, string | number | null>>,
  isXKey: boolean
): SheetNumberFormatKind {
  if (isXKey) return "text";
  const hasAnyNumber = rows.some((r) => typeof r[colKey] === "number");
  if (!hasAnyNumber) return "text";

  if (
    label.includes("단가") ||
    label.includes("요금") ||
    label.includes("티켓") ||
    label.includes("가격") ||
    label.includes("매출") ||
    label.includes("금액")
  ) {
    return "currency";
  }
  if (
    label.includes("점유") ||
    label.includes("비중") ||
    label.includes("증감") ||
    label.includes("드롭") ||
    label.includes("회복") ||
    label.includes("독식") ||
    label.includes("비율") ||
    label.includes("%")
  ) {
    return "percent_point";
  }
  const hasDecimal = rows.some((r) => {
    const v = r[colKey];
    return typeof v === "number" && !Number.isInteger(v);
  });
  return hasDecimal ? "decimal" : "integer";
}

function mapCustomChartType(chartType: CustomChartType): SheetChartKind {
  switch (chartType) {
    case "bar":
      return "COLUMN";
    case "horizontalBar":
      return "BAR";
    case "line":
      return "LINE";
    case "combo":
      return "COMBO";
    case "doughnut":
      return "DOUGHNUT";
    case "table":
      return "NONE";
  }
}

export function buildCustomSheetSpec(
  data: CustomAnalysisPayload,
  opts: { chartType: CustomChartType }
): SheetExportSpec {
  const seriesKeySet = new Set(data.series.map((s) => s.key));
  const rowKeys = data.rows.length > 0 ? Object.keys(data.rows[0]) : [];
  const extraKeys = rowKeys.filter((k) => k !== data.xKey && !seriesKeySet.has(k));
  const orderedKeys = [data.xKey, ...data.series.map((s) => s.key), ...extraKeys];

  const headers = orderedKeys.map((key) => {
    const matched = data.series.find((s) => s.key === key);
    return matched ? matched.label : key;
  });

  const columnFormats: SheetNumberFormatKind[] = orderedKeys.map((key, idx) =>
    inferCustomColumnFormat(headers[idx], key, data.rows, key === data.xKey)
  );

  const tableRows = data.rows.map((row) => orderedKeys.map((key) => row[key] ?? null));

  const kind = mapCustomChartType(opts.chartType);
  const series: SheetChartSeriesSpec[] = data.series.map((s, idx) => ({
    columnIndex: idx + 1,
    label: s.label,
    seriesType:
      kind === "COMBO"
        ? (s.type ?? (idx > 0 ? "line" : "bar")) === "line"
          ? "LINE"
          : "COLUMN"
        : undefined,
    targetAxis: s.yAxisId === "y1" ? "RIGHT_AXIS" : "LEFT_AXIS",
    colorHex: SHARE_COLORS[idx % SHARE_COLORS.length],
  }));

  return {
    title: data.title,
    sheetName: data.title,
    subtitle: data.description,
    headers,
    rows: tableRows,
    columnFormats,
    chart: {
      kind,
      title: data.title,
      stackedType: kind === "COLUMN" || kind === "COMBO" ? "NOT_STACKED" : undefined,
      domainColumnIndex: 0,
      xAxisTitle: data.xKey,
      leftAxisTitle: data.series[0]?.label ?? "",
      rightAxisTitle: data.series.find((s) => s.yAxisId === "y1")?.label,
      series,
    },
    extraSection: {
      title: "실행된 BigQuery SQL",
      headers: ["SQL"],
      rows: [[data.sql]],
    },
  };
}
