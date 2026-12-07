import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ADMIN_USERNAME_MAX_LENGTH,
  ERROR_MESSAGES,
  adminLoginSchema,
} from '@license-system/shared';
import { Alert, Button, Card, Form, Input, Typography, theme } from 'antd';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useLogin } from '../../api/admin-auth';
import { useAuthStore } from '../../auth/auth-store';
import type { LoginLocationState } from '../../auth/require-auth';
import { apiErrorMessage } from '../../utils/api-error';

const { Title, Text } = Typography;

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

export function LoginPage() {
  const status = useAuthStore((state) => state.status);
  const endReason = useAuthStore((state) => state.endReason);
  const setSession = useAuthStore((state) => state.setSession);
  const clearEndReason = useAuthStore((state) => state.clearEndReason);
  const location = useLocation();
  const navigate = useNavigate();
  const login = useLogin();
  const { token } = theme.useToken();

  const target = redirectTarget(location.state);
  if (status === 'authenticated') {
    return <Navigate to={target} replace />;
  }

  const errorMessage = login.isError
    ? apiErrorMessage(login.error)
    : endReason
      ? ERROR_MESSAGES[endReason]
      : null;

  const onFinish = (values: LoginFormValues) => {
    clearEndReason();
    login.mutate(adminLoginSchema.parse(values), {
      onSuccess: ({ accessToken, me }) => {
        setSession(accessToken, me);
        navigate(target, { replace: true });
      },
    });
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: token.colorBgLayout,
      }}
    >
      <Card style={{ width: '100%', maxWidth: 400 }}>
        <Title level={3} style={{ marginBottom: 0 }}>
          Đăng nhập
        </Title>
        <Text type="secondary">License Admin</Text>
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
      </Card>
    </div>
  );
}
