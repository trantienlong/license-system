---
id: 1
type: story
title: "Khởi tạo monorepo"
parent: epic-platform-admin-users
covers: [R1]
after: []
refined: true
hitl: false
risk: medium
---

# Khởi tạo monorepo

## Description

Lập khung pnpm workspaces để các story sau chỉ việc thêm module. Story này chốt định dạng module và bảng phiên bản thư viện một lần, các story sau dùng lại, không quyết lại.

## Requirements

1. **Chạy dev bằng một lệnh** (R1; TCCN 1)
   **Given** repo vừa clone, Docker đang chạy
   **When** chạy `pnpm install && pnpm dev`
   **Then** `GET http://localhost:3000/api/health` trả `{status:"ok"}`
   **And** admin Vite chạy ở cổng 5173, gọi `/api/health` qua proxy nhận cùng kết quả, và proxy có khai báo `/ws`

2. **Cấu trúc thư mục** (R1; TCCN 2)
   **Given** repo sau story này
   **When** liệt kê thư mục gốc
   **Then** có `apps/api`, `apps/admin`, `packages/shared`, `client-sdk`, `docker` đúng architecture mục 4

3. **Hai PostgreSQL cho dev và test** (R1; TCCN 3)
   **Given** Docker đang chạy
   **When** bật `docker-compose.dev.yml`
   **Then** có PostgreSQL dev và `postgres-test`, kết nối được bằng chuỗi trong `.env.example`

4. **Script gốc xanh** (R1; TCCN 4)
   **Given** repo sau story này
   **When** chạy `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` ở gốc
   **Then** lệnh chạy cho cả ba package và đều xanh
   **And** cả ba package bật TypeScript `strict` và dùng chung ESLint + Prettier

5. **Shared dùng được từ hai phía** (R1; TCCN 5, 6)
   **Given** enum `AdminRole` trong `packages/shared`
   **When** api và admin cùng import nó rồi chạy `build` và `test`
   **Then** cả hai package build và test thành công
   **And** định dạng module (CJS / ESM) đã chốt cho api, admin, `packages/shared` và Prisma client được ghi vào Dev Notes và architecture mục 3

6. **Bảng phiên bản** (R1; TCCN 7)
   **Given** story hoàn tất
   **When** đối chiếu `package.json` với architecture mục 3
   **Then** các thư viện chính được ghim phiên bản và architecture mục 3 có bảng phiên bản khớp

7. **E2E chạy tuần tự trên postgres-test** (R1; TCCN 8)
   **Given** `postgres-test` đang chạy và hai file e2e mẫu cùng ghi vào một bảng
   **When** chạy `pnpm --filter api test:e2e`
   **Then** Jest chạy `--runInBand`, DB được reset giữa hai file và cả hai xanh

## Boundaries

- Schema Prisma đầy đủ thuộc Story 1.2; ở đây Prisma chỉ cần chạy được để chốt định dạng module.
- `/api/health` kiểm tra kết nối DB thuộc Story 7.3 (TCCN 4).

## References

- parent — _bmad-output/initiative-license-system/tickets/epic-platform-admin-users/epic-platform-admin-users.md, section Requirements (R1)
- epics — docs/planning/epics.md › Epic 1, Story 1.1 (bản gốc tiêu chí chấp nhận; khác biệt thì bản gốc thắng)
- architecture — docs/planning/architecture.md mục 3, 4, 13
- rules — AGENTS.md › Công nghệ, Kiểm thử
