export function formatAudience(value: number): string {
  if (value >= 10_000) {
    return `${(value / 10_000).toLocaleString("ko-KR", {
      maximumFractionDigits: 1,
    })}만 명`;
  }
  return `${Math.round(value).toLocaleString("ko-KR")}명`;
}

export function formatAudienceAxis(value: number): string {
  if (value >= 10_000) {
    return `${Math.round(value / 10_000).toLocaleString("ko-KR")}만`;
  }
  return value.toLocaleString("ko-KR");
}

export function formatSales(value: number): string {
  if (value >= 100_000_000) {
    return `${(value / 100_000_000).toLocaleString("ko-KR", {
      maximumFractionDigits: 1,
    })}억 원`;
  }
  if (value >= 10_000) {
    return `${Math.round(value / 10_000).toLocaleString("ko-KR")}만 원`;
  }
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

export function formatSalesAxis(value: number): string {
  if (value >= 100_000_000) {
    return `${Math.round(value / 100_000_000).toLocaleString("ko-KR")}억`;
  }
  return value.toLocaleString("ko-KR");
}

export function formatMovieCount(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}편`;
}

export function formatCount(value: number): string {
  return Math.round(value).toLocaleString("ko-KR");
}

export function formatGenericValue(value: number, label = ""): string {
  if (label.includes("매출") || label.includes("금액")) {
    return formatSales(value);
  }
  if (label.includes("관객")) {
    return formatAudience(value);
  }
  if (label.includes("영화") || label.includes("편수") || label.includes("작품")) {
    return formatMovieCount(value);
  }
  if (label.includes("점유") || label.includes("비중") || label.includes("%")) {
    return `${value.toFixed(1)}%`;
  }
  if (label.includes("상영") || label.includes("스크린")) {
    return `${formatCount(value)}회`;
  }
  if (!Number.isInteger(value)) {
    return value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  }
  return formatCount(value);
}

export function formatGenericAxis(value: number, label = ""): string {
  if (label.includes("매출") || label.includes("금액")) {
    return formatSalesAxis(value);
  }
  if (label.includes("관객")) {
    return formatAudienceAxis(value);
  }
  return value.toLocaleString("ko-KR");
}
