import { ANNOUNCEMENT_LEVEL_LABELS, AnnouncementLevel } from '@license-system/shared';
import { Button, Typography } from 'antd';

const { Text } = Typography;

const PREVIEW_TITLE = 'Xem trước';
const PREVIEW_BUTTON = 'Đã hiểu';
const TITLE_PLACEHOLDER = 'Tiêu đề thông báo';
const CONTENT_PLACEHOLDER = 'Nội dung thông báo';

/** Màu của hộp thông báo trong phần mềm (UX 4.7): xanh cho Thông tin, cam cho Cảnh báo. */
const LEVEL_COLORS: Readonly<Record<AnnouncementLevel, string>> = {
  INFO: '#1677ff',
  WARNING: '#fa8c16',
};

export interface AnnouncementPreviewProps {
  title?: string;
  content?: string;
  level?: AnnouncementLevel;
}

/**
 * Khung "Xem trước" của Drawer thông báo: hộp như modal thông báo trong phần mềm (UX 4.7) với viền
 * và thanh tiêu đề theo màu mức độ, nội dung giữ xuống dòng (`white-space: pre-wrap`), nút
 * [Đã hiểu] (chỉ để xem, không làm gì). Ô trống hiện chữ gợi ý.
 */
export function AnnouncementPreview({ title, content, level }: AnnouncementPreviewProps) {
  const current = level ?? AnnouncementLevel.INFO;
  const color = LEVEL_COLORS[current];
  const shownTitle = title?.trim() ? title.trim() : TITLE_PLACEHOLDER;
  // Trim hai đầu như schema và server lưu; xuống dòng ở giữa giữ nguyên.
  const shownContent = content?.trim() ? content.trim() : CONTENT_PLACEHOLDER;

  return (
    <section aria-label={PREVIEW_TITLE}>
      <Text strong>{PREVIEW_TITLE}</Text>
      <div
        data-testid="preview-box"
        data-level={current}
        style={{
          marginTop: 8,
          border: `1px solid ${color}`,
          borderRadius: 8,
          overflow: 'hidden',
          background: '#fff',
        }}
      >
        <div
          data-testid="preview-title-bar"
          style={{ background: color, color: '#fff', padding: '8px 16px' }}
        >
          <div style={{ fontSize: 12, opacity: 0.9 }}>{ANNOUNCEMENT_LEVEL_LABELS[current]}</div>
          <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{shownTitle}</div>
        </div>
        <div
          data-testid="preview-content"
          style={{ padding: 16, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          {shownContent}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 16px 16px' }}>
          <Button
            type="primary"
            style={{ background: color, borderColor: color }}
            onClick={() => undefined}
          >
            {PREVIEW_BUTTON}
          </Button>
        </div>
      </div>
    </section>
  );
}
