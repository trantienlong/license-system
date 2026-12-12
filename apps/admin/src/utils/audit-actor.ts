import { auditActorName, auditActorText } from '@license-system/shared';

/**
 * "Họ tên (username)" của người thực hiện. Nhãn và cách ghi dùng chung với file xuất nhật ký (Story
 * 6.1) nên nằm ở `packages/shared`.
 */
export const actorName = auditActorName;

/**
 * Người thực hiện của một dòng nhật ký: "Họ tên (username)"; không có người thực hiện là "Hệ
 * thống"; user đã bị xóa hẳn là "Tài khoản đã xóa". Dùng ở trang Nhật ký và tab Nhật ký của khách.
 */
export const actorText = auditActorText;
