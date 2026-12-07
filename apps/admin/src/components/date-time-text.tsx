import dayjs from 'dayjs';
import { formatVnDateTime } from '../utils/vn-time';

const EMPTY = '—';

export interface DateTimeTextProps {
  value: string | Date | null | undefined;
}

/** Mốc thời gian theo giờ VN, dạng `DD/MM/YYYY HH:mm`. Rỗng hoặc không hợp lệ thì hiện "—". */
export function DateTimeText({ value }: DateTimeTextProps) {
  const empty = value === null || value === undefined || value === '' || !dayjs(value).isValid();
  return <span>{empty ? EMPTY : formatVnDateTime(value)}</span>;
}
