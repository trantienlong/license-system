# Deferred work

- source_plan: `_bmad-output/initiative-license-system/tickets/epic-platform-admin-users/tickets/story-quan-ly-nhan-vien-plan.md`
  summary: Story 2.2 phải chuyển hai truy vấn khách của module nhân viên (`StaffService.stats` đếm khách theo `ownerId`, `StaffService.remove` đếm khách còn phụ trách) sang `CustomerScopeService`, và thêm các route `/api/admin/staff*` vào e2e ma trận phạm vi.
  evidence: AGENTS.md quy tắc 1 buộc mọi truy vấn dính tới khách đi qua `CustomerScopeService` và mọi endpoint mới có dòng trong ma trận phạm vi. Story 1.10 viết hai truy vấn này bằng Prisma trực tiếp vì service đó chưa có (intent của story loại nó ra, Story 2.2). Endpoint chỉ cho ADMIN và chỉ trả số tổng hợp, nên hiện không lộ dữ liệu ngoài phạm vi.
