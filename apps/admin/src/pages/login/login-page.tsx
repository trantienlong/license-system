import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
  ERROR_MESSAGES,
  adminLoginSchema,
} from '@license-system/shared';
import { Alert, Button, Form, Input, Typography } from 'antd';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useForgotPasswordStatus, useLogin } from '../../api/admin-auth';
import { useAuthStore } from '../../auth/auth-store';
import type { LoginLocationState } from '../../auth/require-auth';
import { AuthCard } from '../../components/auth-card';
import { apiErrorMessage } from '../../utils/api-error';

const { Text } = Typography;

interface LoginFormValues {
  username: string;
  password: string;
}

/**
 * Trang bị chặn trước khi về `/login` (`RequireAuth`), mặc định `/`. Chỉ nhận đường dẫn trong app:
 * `//…` và `/\…` là URL ngoài (react-router báo lỗi "External navigation is not allowed").
 */
function redirectTarget(state: unknown): string {
  const from = (state as LoginLocationState | null)?.from;
  return typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    !from.startsWith('/\\')
    ? from
    : '/';
}

/**
 * Dưới nút Đăng nhập: link "Quên mật khẩu?" khi SMTP đã cấu hình; chưa cấu hình hoặc không tải được
 * cờ thì hướng dẫn liên hệ Admin; đang tải thì chưa hiện gì.
 */
function ForgotPasswordHint() {
  const forgotStatus = useForgotPasswordStatus();
  if (forgotStatus.data?.enabled === true) {
    return (
      <div style={{ marginTop: 16, textAlign: 'center' }}>
        <Link to="/forgot-password">Quên mật khẩu?</Link>
      </div>
    );
  }
  if (forgotStatus.isError || forgotStatus.data?.enabled === false) {
    return (
      <div style={{ marginTop: 16, textAlign: 'center' }}>
        <Text type="secondary">Liên hệ Admin để đặt lại mật khẩu</Text>
      </div>
    );
  }
  return null;
}

export function LoginPage() {
  const status = useAuthStore((state) => state.status);
  const endReason = useAuthStore((state) => state.endReason);
  const setSession = useAuthStore((state) => state.setSession);
  const clearEndReason = useAuthStore((state) => state.clearEndReason);
  const requestLoginSummary = useAuthStore((state) => state.requestLoginSummary);
  const location = useLocation();
  const navigate = useNavigate();
  const login = useLogin();

  const target = redirectTarget(location.state);
  if (status === 'authenticated') {
    return <Navigate to={target} replace />;
  }

  const errorMessage = login.isError
    ? apiErrorMessage(login.error)
    : endReason
      ? ERROR_MESSAGES[endReason]
      : null;
  // Vừa đặt lại mật khẩu (`/reset-password`): báo cho tới lần bấm Đăng nhập đầu tiên.
  const passwordReset =
    (location.state as LoginLocationState | null)?.passwordReset === true &&
    login.isIdle &&
    !errorMessage;

  const onFinish = (values: LoginFormValues) => {
    clearEndReason();
    login.mutate(adminLoginSchema.parse(values), {
      onSuccess: ({ accessToken, me }) => {
        setSession(accessToken, me);
        // Hộp thoại tóm tắt (Story 5.3) hiện khi vào khung web admin, kể cả sau bước buộc đổi mật khẩu.
        requestLoginSummary();
        navigate(target, { replace: true });
      },
    });
  };

  return (
    <AuthCard title="Đăng nhập">
      {passwordReset && (
        <Alert
          type="success"
          showIcon
          title="Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới"
          style={{ marginTop: 16 }}
        />
      )}
      {errorMessage && (
        <Alert type="error" showIcon title={errorMessage} style={{ marginTop: 16 }} />
      )}
      <Form<LoginFormValues>
        layout="vertical"
        requiredMark={false}
        onFinish={onFinish}
        style={{ marginTop: 16 }}
      >
        <Form.Item
          label="Tên đăng nhập"
          name="username"
          rules={[{ required: true, whitespace: true, message: 'Nhập tên đăng nhập' }]}
        >
          <Input autoFocus autoComplete="username" maxLength={ADMIN_USERNAME_MAX_LENGTH} />
        </Form.Item>
        <Form.Item
          label="Mật khẩu"
          name="password"
          rules={[{ required: true, message: 'Nhập mật khẩu' }]}
        >
          <Input.Password autoComplete="current-password" maxLength={ADMIN_PASSWORD_MAX_LENGTH} />
        </Form.Item>
        <Form.Item style={{ marginBottom: 0 }}>
          <Button type="primary" htmlType="submit" block loading={login.isPending}>
            Đăng nhập
          </Button>
        </Form.Item>
      </Form>
      <ForgotPasswordHint />
    </AuthCard>
  );
}
