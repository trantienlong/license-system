import type { AuditActor, AuditLogItem } from '@license-system/shared';

const SYSTEM_ACTOR = 'Hệ thống';
const DELETED_ACTOR = 'Tài khoản đã xóa';

/** "Họ tên (username)" của người thực hiện. */
export function actorName(actor: AuditActor): string {
  return `${actor.fullName} (${actor.username})`;
}

/**
 * Người thực hiện của một dòng nhật ký: "Họ tên (username)"; không có người thực hiện là "Hệ
 * thống"; user đã bị xóa hẳn thì báo đã xóa. Dùng ở trang Nhật ký và tab Nhật ký của khách.
 */
export function actorText(item: AuditLogItem): string {
  if (item.actor) {
    return actorName(item.actor);
  }
  return item.actorId === null ? SYSTEM_ACTOR : DELETED_ACTOR;
}
