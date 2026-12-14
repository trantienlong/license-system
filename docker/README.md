# docker

## Caddyfile

`docker/Caddyfile` là cấu hình Caddy đứng trước api (Story 7.2):

- `/api/*` và `/ws*` (Socket.IO): `reverse_proxy` tới `API_UPSTREAM`, giữ nguyên đường dẫn. Header bảo mật của API do helmet của api đặt.
- Còn lại: phục vụ bản build web admin ở `/srv/admin`; đường dẫn không có file (ví dụ `/customers`) trả `index.html`. Chỉ nhánh này có `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- Bỏ header `Server` (và `Via` của reverse_proxy) ở mọi phản hồi.
- Không khai báo `trusted_proxies`: Caddy bỏ `X-Forwarded-For` client tự gửi và đặt lại bằng IP của client. api đặt `trust proxy` = 1 nên Caddy phải là proxy duy nhất trước api.

Biến môi trường:

| Biến           | Mặc định    | Ý nghĩa                                                                                                  |
| -------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `DOMAIN`       | `localhost` | Địa chỉ site. `:80` để chạy HTTP thường (máy dev, test). `localhost` thì HTTPS bằng CA nội bộ của Caddy. |
| `API_UPSTREAM` | `api:3000`  | Địa chỉ api (`host:port`).                                                                               |

## Chạy Caddy ở máy dev

1. Build web admin (Caddy phục vụ `apps/admin/dist`): `pnpm --filter admin build`.
2. Chạy api: `pnpm dev` (api ở cổng 3000).
3. Ở gốc repo:

   ```sh
   docker run --rm --name license-caddy \
     -p 127.0.0.1:8080:80 \
     --add-host host.docker.internal:host-gateway \
     -e DOMAIN=:80 \
     -e API_UPSTREAM=host.docker.internal:3000 \
     -v "$PWD/docker/Caddyfile:/etc/caddy/Caddyfile:ro" \
     -v "$PWD/apps/admin/dist:/srv/admin:ro" \
     caddy:2.11.9-alpine
   ```

4. Mở `http://localhost:8080`.

Image ghim tag `caddy:2.11.9-alpine` (bản ổn định mới nhất lúc làm Story 7.2), test dùng thêm `curlimages/curl:8.24.0`.

## Kiểm tra Caddy thật

```sh
TEST_DATABASE_URL=postgresql://license:license@localhost:5433/license_test pnpm check:caddy
```

Lệnh build web admin rồi chạy `apps/api/test/caddy/caddy.caddy-spec.ts` (`pnpm --filter api test:caddy`): dựng api thật, một container Caddy và hai container curl ở hai IP khác nhau, kiểm khóa đăng nhập và giới hạn 300 request / phút theo IP client (kể cả `X-Forwarded-For` giả), log ghi IP client, CSP và header của trang admin, `/api` và `/ws` tới api. Cần Docker đang chạy và DB `postgres-test` (`pnpm db:up`); lệnh xóa sạch DB test như `test:e2e`. Không nằm trong `pnpm test` hay `test:e2e`.

## Story 7.3

Dockerfile của api và admin, `docker-compose.yml` production, TLS cho domain thật, HSTS, sao lưu: làm ở Story 7.3 (dùng lại `docker/Caddyfile`).
