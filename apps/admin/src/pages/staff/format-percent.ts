const percentFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

/** Tỉ lệ phần trăm kiểu Việt Nam: `10,5%`, `7,25%`, `0%`. */
export function formatPercent(value: number): string {
  return `${percentFormat.format(value)}%`;
}
