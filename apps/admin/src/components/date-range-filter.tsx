import { DatePicker, Flex, Segmented } from 'antd';
import dayjs from 'dayjs';
import {
  DATE_RANGE_PRESETS,
  DATE_RANGE_PRESET_LABELS,
  presetRange,
  type DateRangePreset,
  type DateRangeValue,
} from '../utils/date-range-presets';

const { RangePicker } = DatePicker;

const DISPLAY_FORMAT = 'DD/MM/YYYY';
const QUERY_DATE_FORMAT = 'YYYY-MM-DD';

const PRESET_OPTIONS = DATE_RANGE_PRESETS.map((preset) => ({
  value: preset,
  label: DATE_RANGE_PRESET_LABELS[preset],
}));

export interface DateRangeFilterProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
}

/**
 * Bộ lọc thời gian dùng chung của các trang thống kê (FR-107, Story 6.3; dùng lại ở Story 6.4–6.8):
 * sáu mốc (Hôm nay · 7 ngày · Tháng này · Tháng trước · Năm nay · Tùy chọn) và ô khoảng ngày. Chọn một
 * mốc thì điền khoảng của mốc đó theo ngày VN; chọn "Tùy chọn" thì giữ khoảng hiện tại; sửa ô khoảng
 * ngày thì chuyển sang "Tùy chọn". Giá trị `from`, `to` là ngày VN `YYYY-MM-DD`. Mặc định của trang:
 * `defaultDateRange()` ("Tháng này").
 */
export function DateRangeFilter({ value, onChange }: DateRangeFilterProps) {
  const onPreset = (preset: DateRangePreset) => {
    onChange(preset === 'custom' ? { ...value, preset } : { preset, ...presetRange(preset) });
  };

  return (
    <Flex wrap gap={12} align="center">
      <Segmented<DateRangePreset>
        aria-label="Khoảng thời gian"
        options={PRESET_OPTIONS}
        value={value.preset}
        onChange={onPreset}
      />
      <RangePicker
        aria-label="Khoảng ngày"
        format={DISPLAY_FORMAT}
        placeholder={['Từ ngày', 'Đến ngày']}
        allowClear={false}
        // dayjs đọc `YYYY-MM-DD` là 00:00 giờ máy của đúng ngày đó: ô hiện và trả lại đúng ngày VN.
        value={[dayjs(value.from), dayjs(value.to)]}
        onChange={(dates) => {
          const [from, to] = dates ?? [];
          if (from && to) {
            onChange({
              preset: 'custom',
              from: from.format(QUERY_DATE_FORMAT),
              to: to.format(QUERY_DATE_FORMAT),
            });
          }
        }}
      />
    </Flex>
  );
}
