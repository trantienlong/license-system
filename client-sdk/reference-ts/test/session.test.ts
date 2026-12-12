import { describe, expect, it } from 'vitest';
import { errorReply } from './support/fake-server.ts';
import { TOKEN, createHarness, k1, loggedInStore, storeState } from './support/harness.ts';

const EMPTY_STORE = { sessionToken: null, envelope: null, lastServerTime: null };

describe('phiên kết thúc và buộc đổi mật khẩu (TCCN 4)', () => {
  it.each(['SESSION_REVOKED', 'DEVICE_REVOKED', 'PASSWORD_RESET'])(
    '401 %s: xóa token, envelope, lastServerTime và phát loginRequired kèm mã',
    async (code) => {
      const h = createHarness({ initial: loggedInStore() });
      h.server.reply(errorReply(401, code));
      expect(await h.client.gate()).toEqual({ type: 'loginRequired', code });
      expect(h.states).toEqual([{ type: 'loginRequired', code }]);
      expect(await storeState(h.store)).toEqual(EMPTY_STORE);
      expect(h.clock.pending()).toEqual([]);

      // Gate sau đó không gọi server.
      expect(await h.client.gate()).toEqual({ type: 'loginRequired', code: null });
      expect(h.server.requests).toHaveLength(1);
    },
  );

  it('401 không đọc được body: vẫn xóa dữ liệu, loginRequired với code null', async () => {
    const h = createHarness({ initial: loggedInStore() });
    h.server.reply({ kind: 'http', status: 401, text: 'Unauthorized' });
    expect(await h.client.gate()).toEqual({ type: 'loginRequired', code: null });
    expect(await storeState(h.store)).toEqual(EMPTY_STORE);
  });

  it('403 MUST_CHANGE_PASSWORD: phát mustChangePassword, giữ token; đổi mật khẩu xong gate phát open', async () => {
    const initial = loggedInStore();
    const h = createHarness({ initial });
    h.server.reply(
      errorReply(403, 'MUST_CHANGE_PASSWORD'),
      { kind: 'http', status: 204 },
      h.server.license(k1),
    );

    expect(await h.client.gate()).toEqual({ type: 'mustChangePassword' });
    expect(await storeState(h.store)).toEqual({
      sessionToken: TOKEN,
      envelope: JSON.parse(initial.envelope ?? 'null'),
      lastServerTime: initial.lastServerTime,
    });
    expect(h.clock.pending()).toEqual([]);

    await h.client.changePassword({ newPassword: 'mat-khau-moi-123' });
    const change = h.server.requests[1];
    expect(change?.path).toBe('/auth/change-password');
    expect(change?.body).toEqual({ newPassword: 'mat-khau-moi-123' });
    expect(change?.headers.authorization).toBe(`Bearer ${TOKEN}`);

    expect(await h.client.gate()).toMatchObject({ type: 'open', status: 'ACTIVE', offline: false });
    expect(h.states.map((s) => s.type)).toEqual(['mustChangePassword', 'open']);
  });
});
