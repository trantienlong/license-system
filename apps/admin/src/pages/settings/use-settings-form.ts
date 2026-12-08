import type {
  EditableSettingGroup,
  EditableSettings,
  EditableSettingsInput,
} from '@license-system/shared';
import { App, Form } from 'antd';
import { useUpdateSettings } from '../../api/settings';
import { apiErrorMessage, apiFieldErrors } from '../../utils/api-error';

export const SAVED_MESSAGE = 'Đã lưu cấu hình.';

/**
 * Form của một Card cấu hình. `save` gửi `PUT /settings/{nhóm}`: thành công thì đưa phản hồi của
 * server vào form (giá trị đã trim, `pass` đã che) và báo "Đã lưu cấu hình."; lỗi thì gắn lỗi theo
 * `details.fields` vào từng ô và báo bằng `message.error`.
 */
export function useSettingsForm<G extends EditableSettingGroup, V extends object>(
  group: G,
  toFormValues: (data: EditableSettings[G]) => V,
) {
  const [form] = Form.useForm<V>();
  const update = useUpdateSettings(group);
  const { message } = App.useApp();

  const save = (values: V) => {
    update.mutate(values as unknown as EditableSettingsInput[G], {
      onSuccess: (data) => {
        form.setFieldsValue(toFormValues(data) as Parameters<typeof form.setFieldsValue>[0]);
        void message.success(SAVED_MESSAGE);
      },
      onError: (err) => {
        type FieldErrors = Parameters<typeof form.setFields>[0];
        form.setFields(
          apiFieldErrors(err).map(({ field, message: error }) => ({
            name: field.split('.'),
            errors: [error],
          })) as FieldErrors,
        );
        void message.error(apiErrorMessage(err));
      },
    });
  };

  return { form, save, saving: update.isPending };
}
