import {
  ADMIN_PASSWORD_MAX_LENGTH,
  ERROR_MESSAGES,
  ErrorCode,
  adminResetPasswordSchema,
} from '@license-system/shared';
import { Alert, Button, Form, Input, type FormRule } from 'antd';
import { useNavigate, useSearchParams } from 'react-router';
import { useResetPassword } from '../../api/admin-auth';
import type { LoginLocationState } from '../../auth/require-auth';
import { AuthCard } from '../../components/auth-card';
import { apiErrorCode, apiErrorMessage } from '../../utils/api-error';
import { zodRule } from '../../utils/zod-rule';

interface ResetPasswordFormValues {
  newPassword: string;
  confirmPassword: string;
}

const confirmPasswordRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, value: unknown) =>
    !value || value === getFieldValue('newPassword')
      ? Promise.resolve()
      : Promise.reject(new Error('Mật khẩu nhập lại không khớp.')),
});

/**
 * Trang Đặt lại mật khẩu (FR-04, UX 3.1), công khai, mở từ link trong email
 * (`/reset-password?token=…`). Link thiếu token hoặc token không còn dùng được thì chỉ báo lỗi và
 * đưa về trang đăng nhập. Đặt lại xong (server đã thu hồi mọi phiên) thì về `/login` với thông báo.
 */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const resetPassword = useResetPassword();
  const token = searchParams.get('token') ?? '';

  const linkInvalid =
    !adminResetPasswordSchema.shape.token.safeParse(token).success ||
    apiErrorCode(resetPassword.error) === ErrorCode.RESET_TOKEN_INVALID;

  if (linkInvalid) {
    return (
      <AuthCard title="Đặt lại mật khẩu">
        <Alert
          type="error"
          showIcon
          title={ERROR_MESSAGES.RESET_TOKEN_INVALID}
          style={{ marginTop: 16 }}
        />
        <Button
          type="primary"
          block
          onClick={() => navigate('/login', { replace: true })}
          style={{ marginTop: 16 }}
        >
          Về trang đăng nhập
        </Button>
      </AuthCard>
    );
  }

  const onFinish = (values: ResetPasswordFormValues) => {
    const input = adminResetPasswordSchema.parse({ token, newPassword: values.newPassword });
    resetPassword.mutate(input, {
      onSuccess: () => {
        const state: LoginLocationState = { passwordReset: true };
        navigate('/login', { replace: true, state });
      },
    });
  };

  return (
    <AuthCard title="Đặt lại mật khẩu">
      {resetPassword.isError && (
        <Alert
          type="error"
          showIcon
          title={apiErrorMessage(resetPassword.error)}
          style={{ marginTop: 16 }}
        />
      )}
      <Form<ResetPasswordFormValues>
        layout="vertical"
        requiredMark={false}
        onFinish={onFinish}
        style={{ marginTop: 16 }}
      >
        <Form.Item
          label="Mật khẩu mới"
          name="newPassword"
          validateFirst
          rules={[
            { required: true, message: 'Nhập mật khẩu mới' },
            zodRule(adminResetPasswordSchema.shape.newPassword),
          ]}
        >
          <Input.Password
            autoFocus
            autoComplete="new-password"
            maxLength={ADMIN_PASSWORD_MAX_LENGTH}
          />
        </Form.Item>
        <Form.Item
          label="Nhập lại mật khẩu mới"
          name="confirmPassword"
          dependencies={['newPassword']}
          rules={[{ required: true, message: 'Nhập lại mật khẩu mới' }, confirmPasswordRule]}
        >
          <Input.Password autoComplete="new-password" maxLength={ADMIN_PASSWORD_MAX_LENGTH} />
        </Form.Item>
        <Form.Item style={{ marginBottom: 0 }}>
          <Button type="primary" htmlType="submit" block loading={resetPassword.isPending}>
            Đặt lại mật khẩu
          </Button>
        </Form.Item>
      </Form>
    </AuthCard>
  );
}
