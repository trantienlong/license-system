import { formatVnd } from '@license-system/shared';

export interface MoneyProps {
  /** Số tiền VND, số nguyên. */
  value: number;
}

/** Số tiền dạng `1.250.000 ₫`. */
export function Money({ value }: MoneyProps) {
  return <span>{formatVnd(value)}</span>;
}
