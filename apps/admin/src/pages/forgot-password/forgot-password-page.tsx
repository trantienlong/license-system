import {
  ADMIN_USERNAME_MAX_LENGTH,
  PASSWORD_RESET_TTL_MINUTES,
  adminForgotPasswordSchema,
} from '@license-system/shared';
import { Alert, Button, Form, Input, Typography } from 'antd';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useForgotPasswordStatus, useRequestPasswordReset } from '../../api/admin-auth';
import { AuthCard } from '../../components/auth-card';
import { apiErrorMessage } from '../../utils/api-error';

const { Paragraph } = Typography;

const SENT_MESSAGE = `Nếu tài khoản có email, link đặt lại đã được gửi. Link hết hạn sau ${PASSWORD_RESET_TTL_MINUTES} phút.`;

interface ForgotPasswordFormValues {
  username: string;
}

/**
 * Trang Quên mật khẩu (FR-04, UX 3.1), công khai. SMTP chưa cấu hình thì chỉ hướng dẫn liên hệ
 * Admin. Gửi xong luôn hiện cùng một câu, có gửi email hay không (không lộ tài khoản).
 */
export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const forgotStatus = useForgotPasswordStatus();
  const requestReset = useRequestPasswordReset();

  const toLogin = () => navigate('/login');
  const onFinish = (values: ForgotPasswordFormValues) => {
    requestReset.mutate(adminForgotPasswordSchema.parse(values));
  };

  let content: ReactNode;
  if (forgotStatus.data?.enabled === false) {
    content = (
      <>
        <Paragraph type="secondary" style={{ marginTop: 16 }}>
          Liên hệ Admin để đặt lại mật khẩu
        </Paragraph>
        <Button type="primary" block onClick={toLogin}>
          Về trang đăng nhập
        </Button>
      </>
    );
  } else if (requestReset.isSuccess) {
    content = (
      <>
        <Alert type="success" showIcon title={SENT_MESSAGE} style={{ marginTop: 16 }} />
        <Button type="primary" block onClick={toLogin} style={{ marginTop: 16 }}>
          Về trang đăng nhập
        </Button>
      </>
    );
  } else {
    content = (
      <>
        {requestReset.isError && (
          <Alert
            type="error"
            showIcon
            title={apiErrorMessage(requestReset.error)}
            style={{ marginTop: 16 }}
          />
        )}
        <Form<ForgotPasswordFormValues>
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
          <Form.Item style={{ marginBottom: 8 }}>
            <Button type="primary" htmlType="submit" block loading={requestReset.isPending}>
              Gửi link đặt lại
            </Button>
          </Form.Item>
        </Form>
        <Button type="link" block onClick={toLogin}>
          Về trang đăng nhập
        </Button>
      </>
    );
  }

  return <AuthCard title="Quên mật khẩu">{content}</AuthCard>;
}
