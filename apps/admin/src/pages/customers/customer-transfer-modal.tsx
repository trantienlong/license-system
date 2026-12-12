import { App, Form, Modal, Select } from 'antd';
import { useTransferCustomerOwner } from '../../api/customers';
import { useStaffList } from '../../api/staff';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';

const TRANSFERRED_MESSAGE = 'Đã chuyển người phụ trách.';
/** Số nhân viên tối đa của ô Nhân viên nhận (một trang `GET /staff`, như ô lọc Người phụ trách). */
const STAFF_PAGE_SIZE = 100;

interface TransferValues {
  toStaffId?: string;
}

export interface CustomerTransferModalProps {
  /** Các khách cần chuyển (một khách từ menu ⋯, hoặc các dòng đã chọn của danh sách). */
  customers: { id: string; fullName: string }[];
  onClose: () => void;
  /** Gọi sau khi chuyển xong, trước khi đóng (ví dụ bỏ chọn các dòng). */
  onTransferred?: () => void;
}

/**
 * Modal Chuyển người phụ trách (Story 2.11, FR-13, UX 3.3, 3.5, chỉ ADMIN): chọn một nhân viên đang
 * hoạt động (nhân viên đã tắt không có trong danh sách); người tạo khách giữ nguyên. Lỗi nhân viên
 * nhận của API hiện dưới ô, modal vẫn mở. Nơi gọi render modal khi mở và gỡ khi đóng.
 */
export function CustomerTransferModal({
  customers,
  onClose,
  onTransferred,
}: CustomerTransferModalProps) {
  const [form] = Form.useForm<TransferValues>();
  const transfer = useTransferCustomerOwner();
  const staff = useStaffList({ page: 1, pageSize: STAFF_PAGE_SIZE });
  const { message } = App.useApp();
  const options = (staff.data?.items ?? [])
    .filter((item) => item.isActive)
    .map((item) => ({ value: item.id, label: `${item.fullName} (${item.username})` }));
  const [first] = customers;
  const title =
    customers.length === 1 && first
      ? `Chuyển người phụ trách của ${first.fullName}`
      : `Chuyển người phụ trách của ${customers.length} khách`;

  const submit = ({ toStaffId }: TransferValues) => {
    if (!toStaffId) {
      return;
    }
    transfer.mutate(
      { customerIds: customers.map((customer) => customer.id), toStaffId },
      {
        onSuccess: () => {
          void message.success(TRANSFERRED_MESSAGE);
          onTransferred?.();
          onClose();
        },
        onError: (err) => {
          const target = apiFieldErrors(err).find(({ field }) => field === 'toStaffId');
          if (!target) {
            void message.error(apiErrorMessage(err));
            return;
          }
          form.setFields([{ name: 'toStaffId', errors: [target.message] }]);
        },
      },
    );
  };

  return (
    <Modal
      open
      title={title}
      okText="Chuyển"
      okButtonProps={{ loading: transfer.isPending }}
      cancelText="Hủy"
      onOk={() => form.submit()}
      onCancel={onClose}
      mask={{ closable: false }}
    >
      <Form<TransferValues>
        form={form}
        layout="vertical"
        name="customer-transfer"
        onFinish={submit}
      >
        <Form.Item
          label="Nhân viên nhận"
          name="toStaffId"
          required
          rules={[{ required: true, message: 'Chọn nhân viên nhận.' }]}
          extra="Người tạo khách giữ nguyên."
        >
          <Select
            showSearch={{ optionFilterProp: 'label' }}
            placeholder="Chọn nhân viên"
            options={options}
            loading={staff.isLoading}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
