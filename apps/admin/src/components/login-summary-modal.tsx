import type { ExpiryRange, NotificationLoginSummary } from '@license-system/shared';
import { Button, Modal, Typography } from 'antd';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useLoginSummary } from '../api/notifications';
import { usePublicSettings } from '../api/settings';
import { useAuthStore } from '../auth/auth-store';
import { useWarnDays } from '../hooks/use-warn-days';

/** Tiêu đề của hộp thoại tóm tắt khi đăng nhập. */
const LOGIN_SUMMARY_TITLE = 'Nhắc gia hạn';

/** Các phần có số > 0, nối bằng " · " (UX 3.1). */
function summaryText(summary: NotificationLoginSummary, warnDays: number): string {
  const parts: string[] = [];
  if (summary.expiringSoon > 0) {
    parts.push(`${summary.expiringSoon} tài khoản sắp hết hạn trong ${warnDays} ngày`);
  }
  if (summary.expired > 0) {
    parts.push(`${summary.expired} tài khoản đã hết hạn`);
  }
  return parts.join(' · ');
}

/**
 * Đích của [Xem danh sách] (Story 5.3; Story 6.4 đổi sang trang Lịch hết hạn): tab "Trong `warnDays`
 * ngày" khi có khách sắp hết hạn, ngược lại tab "Đã hết hạn chưa gia hạn".
 */
function listPath(summary: NotificationLoginSummary): string {
  const range: ExpiryRange = summary.expiringSoon > 0 ? 'warn' : 'expired';
  return `/expiry?tab=${range}`;
}

interface LoginSummaryDialogProps {
  summary: NotificationLoginSummary;
}

/** Modal "Nhắc gia hạn": mở khi `warnDays` đã tải (hoặc lỗi) để số ngày không nháy từ mặc định. */
function LoginSummaryDialog({ summary }: LoginSummaryDialogProps) {
  const navigate = useNavigate();
  const dismiss = useAuthStore((state) => state.dismissLoginSummary);
  const settings = usePublicSettings();
  const warnDays = useWarnDays();

  const openList = () => {
    dismiss();
    navigate(listPath(summary));
  };

  return (
    <Modal
      open={!settings.isPending}
      title={LOGIN_SUMMARY_TITLE}
      onCancel={dismiss}
      footer={[
        <Button key="list" type="primary" onClick={openList}>
          Xem danh sách
        </Button>,
        <Button key="later" onClick={dismiss}>
          Để sau
        </Button>,
      ]}
    >
      <Typography.Paragraph style={{ marginBottom: 0 }}>
        {summaryText(summary, warnDays)}
      </Typography.Paragraph>
    </Modal>
  );
}

/**
 * Tải số tóm tắt rồi hiện Modal khi có số > 0. Lỗi hoặc không có gì thì bỏ qua im lặng và tắt cờ
 * chờ (không hỏi lại trong phiên).
 */
function LoginSummaryLoader() {
  const summary = useLoginSummary();
  const dismiss = useAuthStore((state) => state.dismissLoginSummary);
  const empty = summary.data?.expiringSoon === 0 && summary.data.expired === 0;
  const done = summary.isError || empty;

  useEffect(() => {
    if (done) {
      dismiss();
    }
  }, [done, dismiss]);

  if (!summary.data || done) {
    return null;
  }
  return <LoginSummaryDialog summary={summary.data} />;
}

/**
 * Hộp thoại tóm tắt khi đăng nhập (Story 5.3, FR-93; UX 3.1), đặt trong khung web admin (không chạy
 * ở `/change-password`). Chỉ khi cờ chờ của `auth-store` bật (đăng nhập thành công ở `/login`) mới
 * gọi `GET /notifications/login-summary`: tải lại trang, mở tab mới không hiện và không gọi API.
 * [Để sau], nút X, Esc đóng; [Xem danh sách] đóng rồi mở tab tương ứng của trang Lịch hết hạn.
 */
export function LoginSummaryModal() {
  const pending = useAuthStore((state) => state.loginSummaryPending);
  return pending ? <LoginSummaryLoader /> : null;
}
