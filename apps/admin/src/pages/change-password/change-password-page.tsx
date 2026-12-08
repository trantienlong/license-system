import { ADMIN_PASSWORD_MAX_LENGTH, adminChangePasswordSchema } from '@license-system/shared';
import { Alert, App, Button, Card, Form, Input, Typography, theme, type FormRule } from 'antd';
import { useNavigate } from 'react-router';
import { useChangePassword, useLogout } from '../../api/admin-auth';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';

const { Title, Text } = Typography;

interface ChangePasswordFormValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/**
 * Lỗi đầu tiên của `adminChangePasswordSchema` ở trường `newPassword` (độ dài, khác mật khẩu hiện
 * tại): form và API dùng chung một quy tắc và một thông điệp.
 */
function newPasswordError(currentPassword: unknown, newPassword: unknown): string | undefined {
  const result = adminChangePasswordSchema.safeParse({ currentPassword, newPassword });
  return result.error?.issues.find((issue) => issue.path[0] === 'newPassword')?.message;
}

const newPasswordRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, value: unknown) => {
    // Ô trống do rule `required` báo.
    if (!value) {
      return Promise.resolve();
    }
    const error = newPasswordError(getFieldValue('currentPassword') ?? '', value);
    return error ? Promise.reject(new Error(error)) : Promise.resolve();
  },
});

const confirmPasswordRule: FormRule = ({ getFieldValue }) => ({
  validator: (_rule, value: unknown) =>
    !value || value === getFieldValue('newPassword')
      ? Promise.resolve()
      : Promise.reject(new Error('Mật khẩu nhập lại không khớp.')),
});

/**
 * Trang đổi mật khẩu (FR-03, FR-11). Nằm ngoài khung web admin: người bị buộc đổi mật khẩu chỉ
 * mở được trang này (`RequireAuth`). Bị buộc đổi vẫn phải nhập mật khẩu hiện tại (mật khẩu tạm).
 */
export function ChangePasswordPage() {
  const me = useMe();
  const navigate = useNavigate();
  const changePassword = useChangePassword();
  const logout = useLogout();
  const { message } = App.useApp();
  const { token } = theme.useToken();

  if (!me) {
    return null;
  }
  const forced = me.mustChangePassword;

  const onFinish = (values: ChangePasswordFormValues) => {
    const input = adminChangePasswordSchema.parse({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    changePassword.mutate(input, {
      onSuccess: () => {
        void message.success('Đã đổi mật khẩu.');
        navigate('/', { replace: true });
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
          Đổi mật khẩu
        </Title>
        <Text type="secondary">{me.fullName}</Text>
        {forced && (
          <Alert
            type="info"
            showIcon
            title="Bạn đang dùng mật khẩu tạm. Đổi mật khẩu để tiếp tục."
            style={{ marginTop: 16 }}
          />
        )}
        {changePassword.isError && (
          <Alert
            type="error"
            showIcon
            title={apiErrorMessage(changePassword.error)}
            style={{ marginTop: 16 }}
          />
        )}
        <Form<ChangePasswordFormValues>
          layout="vertical"
          requiredMark={false}
          onFinish={onFinish}
          style={{ marginTop: 16 }}
        >
          <Form.Item
            label="Mật khẩu hiện tại"
            name="currentPassword"
            rules={[{ required: true, message: 'Nhập mật khẩu hiện tại' }]}
          >
            <Input.Password
              autoFocus
              autoComplete="current-password"
              maxLength={ADMIN_PASSWORD_MAX_LENGTH}
            />
          </Form.Item>
          <Form.Item
            label="Mật khẩu mới"
            name="newPassword"
            dependencies={['currentPassword']}
            rules={[{ required: true, message: 'Nhập mật khẩu mới' }, newPasswordRule]}
          >
            <Input.Password autoComplete="new-password" maxLength={ADMIN_PASSWORD_MAX_LENGTH} />
          </Form.Item>
          <Form.Item
            label="Nhập lại mật khẩu mới"
            name="confirmPassword"
            dependencies={['newPassword']}
            rules={[{ required: true, message: 'Nhập lại mật khẩu mới' }, confirmPasswordRule]}
          >
            <Input.Password autoComplete="new-password" maxLength={ADMIN_PASSWORD_MAX_LENGTH} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 8 }}>
            <Button type="primary" htmlType="submit" block loading={changePassword.isPending}>
              Đổi mật khẩu
            </Button>
          </Form.Item>
        </Form>
        {forced ? (
          <Button type="link" block loading={logout.isPending} onClick={() => logout.mutate()}>
            Đăng xuất
          </Button>
        ) : (
          <Button type="link" block onClick={() => navigate('/')}>
            Quay lại
          </Button>
        )}
      </Card>
    </div>
  );
}
