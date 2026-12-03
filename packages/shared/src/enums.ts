/** Vai trò người dùng web admin. Cùng dạng enum Prisma sinh ra nên gán qua lại được. */
export const AdminRole = { ADMIN: 'ADMIN', STAFF: 'STAFF' } as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];
