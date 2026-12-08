import { Button, Form } from 'antd';

/** Nút "Lưu" cuối mỗi Card cấu hình. */
export function SaveButton({ loading }: { loading: boolean }) {
  return (
    <Form.Item style={{ marginBottom: 0 }}>
      <Button type="primary" htmlType="submit" loading={loading}>
        Lưu
      </Button>
    </Form.Item>
  );
}
