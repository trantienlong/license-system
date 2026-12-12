import { AdminRole, CustomerStatus, type CustomerListItem } from '@license-system/shared';
import { App, Button, Dropdown, Space, type MenuProps } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  useDeleteCustomer,
  useResetCustomerPassword,
  useUnlockCustomer,
} from '../../api/customers';
import { TempPasswordModal } from '../../components/temp-password-modal';
import { useMe } from '../../hooks/use-me';
import { apiErrorMessage } from '../../utils/api-error';
import { CustomerLockModal } from './customer-lock-modal';
import { CustomerSetExpiryModal } from './customer-set-expiry-modal';
import { CustomerTransferModal } from './customer-transfer-modal';

const ONE_TIME_NOTE = 'Mật khẩu chỉ hiện một lần. Khách phải đổi mật khẩu khi đăng nhập phần mềm.';
const MORE_LABEL = 'Thao tác khác';

type ActionKey = 'lock' | 'unlock' | 'reset-password' | 'set-expiry' | 'transfer-owner' | 'delete';

export interface CustomerActionsProps {
  customer: Pick<CustomerListItem, 'id' | 'fullName' | 'status' | 'expiresAt'>;
  /**
   * `header`: nút [Khóa] / [Mở khóa] và menu [⋯] (Reset mật khẩu, Đặt hạn tùy chỉnh*, Chuyển người
   * phụ trách*, Xóa) ở đầu trang chi tiết; xóa xong thì về danh sách. `row`: chỉ menu [⋯] (Khóa / Mở
   * khóa, Reset mật khẩu, Chuyển người phụ trách*, Xóa) ở dòng danh sách. (*chỉ ADMIN)
   */
  placement: 'header' | 'row';
}

/**
 * Thao tác trên một khách dùng chung cho đầu trang chi tiết và menu ⋯ của danh sách (UX 3.3, 3.5):
 * Khóa (Modal nhập lý do), Mở khóa, Reset mật khẩu (hiện mật khẩu tạm một lần), Xóa; mỗi thao tác
 * có xác nhận. ADMIN có thêm (Story 2.11) "Đặt hạn tùy chỉnh" (chỉ ở đầu trang) và "Chuyển người phụ
 * trách" (đầu trang và dòng); STAFF không thấy hai mục này.
 */
export function CustomerActions({ customer, placement }: CustomerActionsProps) {
  const { message, modal } = App.useApp();
  const navigate = useNavigate();
  const isAdmin = useMe()?.role === AdminRole.ADMIN;
  const unlock = useUnlockCustomer();
  const reset = useResetCustomerPassword();
  const remove = useDeleteCustomer();
  const [lockOpen, setLockOpen] = useState(false);
  const [setExpiryOpen, setSetExpiryOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const locked = customer.status === CustomerStatus.LOCKED;
  const name = customer.fullName;

  const showError = (err: unknown) => void message.error(apiErrorMessage(err));

  const confirmUnlock = () => {
    modal.confirm({
      title: `Mở khóa khách ${name}?`,
      okText: 'Mở khóa',
      cancelText: 'Hủy',
      onOk: () =>
        unlock
          .mutateAsync(customer.id)
          .then(() => void message.success('Đã mở khóa khách.'), showError),
    });
  };

  const confirmReset = () => {
    modal.confirm({
      title: `Reset mật khẩu của ${name}?`,
      content: 'Mật khẩu cũ hết hiệu lực và mọi phiên phần mềm đang mở bị đăng xuất.',
      okText: 'Reset mật khẩu',
      cancelText: 'Hủy',
      onOk: () =>
        reset
          .mutateAsync(customer.id)
          .then((result) => setTempPassword(result.tempPassword), showError),
    });
  };

  const confirmDelete = () => {
    modal.confirm({
      title: `Xóa khách ${name}?`,
      content: 'Khách không đăng nhập được nữa. Khôi phục được từ Thùng rác.',
      okText: 'Xóa',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () =>
        remove.mutateAsync(customer.id).then(() => {
          void message.success('Đã xóa khách.');
          if (placement === 'header') {
            navigate('/customers');
          }
        }, showError),
    });
  };

  const closeTempPassword = () => {
    setTempPassword(null);
    reset.reset();
  };

  const run = (key: ActionKey) => {
    switch (key) {
      case 'lock':
        setLockOpen(true);
        return;
      case 'unlock':
        confirmUnlock();
        return;
      case 'reset-password':
        confirmReset();
        return;
      case 'set-expiry':
        setSetExpiryOpen(true);
        return;
      case 'transfer-owner':
        setTransferOpen(true);
        return;
      case 'delete':
        confirmDelete();
    }
  };

  const lockItem = locked ? { key: 'unlock', label: 'Mở khóa' } : { key: 'lock', label: 'Khóa' };
  const menuItems: NonNullable<MenuProps['items']> = [
    ...(placement === 'row' ? [lockItem] : []),
    { key: 'reset-password', label: 'Reset mật khẩu' },
    ...(isAdmin && placement === 'header'
      ? [{ key: 'set-expiry', label: 'Đặt hạn tùy chỉnh' }]
      : []),
    ...(isAdmin ? [{ key: 'transfer-owner', label: 'Chuyển người phụ trách' }] : []),
    { key: 'delete', label: 'Xóa', danger: true },
  ];

  const more = (
    <Dropdown
      trigger={['click']}
      menu={{ items: menuItems, onClick: ({ key }) => run(key as ActionKey) }}
    >
      <Button type={placement === 'row' ? 'link' : 'default'} aria-label={MORE_LABEL}>
        ⋯
      </Button>
    </Dropdown>
  );

  return (
    <>
      {placement === 'header' ? (
        <Space wrap>
          {locked ? (
            <Button onClick={() => run('unlock')} loading={unlock.isPending}>
              Mở khóa
            </Button>
          ) : (
            <Button onClick={() => run('lock')}>Khóa</Button>
          )}
          {more}
        </Space>
      ) : (
        more
      )}
      {lockOpen && <CustomerLockModal customer={customer} onClose={() => setLockOpen(false)} />}
      {setExpiryOpen && (
        <CustomerSetExpiryModal customer={customer} onClose={() => setSetExpiryOpen(false)} />
      )}
      {transferOpen && (
        <CustomerTransferModal customers={[customer]} onClose={() => setTransferOpen(false)} />
      )}
      {tempPassword !== null && (
        <TempPasswordModal
          fullName={name}
          tempPassword={tempPassword}
          note={ONE_TIME_NOTE}
          onClose={closeTempPassword}
        />
      )}
    </>
  );
}
