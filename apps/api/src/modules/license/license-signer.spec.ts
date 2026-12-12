import { type KeyObject, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { rawPublicKeyBase64 } from './license-key';
import { LicenseSigner, type SignedEnvelope } from './license-signer';

const PAYLOAD = {
  v: 1,
  status: 'ACTIVE',
  reason: null,
  customerCode: 'KH000123',
  note: 'Khách hàng Nguyễn Văn Ánh, gia hạn 1 tháng ✓',
  expiresAt: '2027-01-03T16:59:59Z',
  daysLeft: 31,
  warn: false,
  update: { required: false, latest: '1.4.0' },
  announcements: [{ id: 'a1', title: 'Thông báo bảo trì', level: 'INFO' }],
};

function signerFor(kid: string): { signer: LicenseSigner; publicKey: string } {
  const { privateKey } = generateKeyPairSync('ed25519');
  const publicKey = rawPublicKeyBase64(privateKey);
  return { signer: new LicenseSigner({ kid, privateKey, publicKey }), publicKey };
}

/** Khóa công khai từ base64 32 byte thô, như phần mềm nhúng (JWK OKP / Ed25519). */
function publicKeyFromRaw(raw: string): KeyObject {
  const x = Buffer.from(raw, 'base64').toString('base64url');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
}

/** Xác minh như giả mã architecture 8.3: chọn khóa theo `kid`, ký trên UTF-8 của `license`. */
function verifyWith(envelope: SignedEnvelope, keys: Record<string, string>): boolean {
  const raw = Object.hasOwn(keys, envelope.kid) ? keys[envelope.kid] : undefined;
  if (raw === undefined) {
    return false;
  }
  return verify(
    null,
    Buffer.from(envelope.license, 'utf8'),
    publicKeyFromRaw(raw),
    Buffer.from(envelope.sig, 'base64url'),
  );
}

/** Đổi một byte (XOR 0x01) ở vị trí `index` của chuỗi base64url sau khi giải mã, rồi mã hóa lại. */
function flipDecodedByte(value: string, index: number): string {
  const bytes = Buffer.from(value, 'base64url');
  bytes[index] ^= 0x01;
  return bytes.toString('base64url');
}

describe('LicenseSigner', () => {
  const { signer, publicKey } = signerFor('k1');
  const keys = { k1: publicKey };

  it('returns exactly {kid, license, sig} with license = base64url(UTF-8 JSON of the payload)', () => {
    const envelope = signer.sign(PAYLOAD);

    expect(Object.keys(envelope)).toEqual(['kid', 'license', 'sig']);
    expect(envelope.kid).toBe('k1');
    expect(envelope.license).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(envelope.license).toBe(
      Buffer.from(JSON.stringify(PAYLOAD), 'utf8').toString('base64url'),
    );
    expect(JSON.parse(Buffer.from(envelope.license, 'base64url').toString('utf8'))).toEqual(
      PAYLOAD,
    );
  });

  it('signs the UTF-8 bytes of the license string with a 64-byte base64url signature', () => {
    const envelope = signer.sign(PAYLOAD);

    expect(envelope.sig).toMatch(/^[A-Za-z0-9_-]{86}$/); // 64 byte, không padding
    expect(Buffer.from(envelope.sig, 'base64url')).toHaveLength(64);
    expect(verifyWith(envelope, keys)).toBe(true);
    // Chữ ký trên chuỗi `license`, không phải trên JSON gốc.
    expect(
      verify(
        null,
        Buffer.from(JSON.stringify(PAYLOAD), 'utf8'),
        publicKeyFromRaw(publicKey),
        Buffer.from(envelope.sig, 'base64url'),
      ),
    ).toBe(false);
  });

  it('is deterministic for the same payload (Ed25519)', () => {
    expect(signer.sign(PAYLOAD)).toEqual(signer.sign(PAYLOAD));
  });

  it.each([0, 1, 17, 40])('fails verification when byte %i of the license changes', (index) => {
    const envelope = signer.sign(PAYLOAD);
    const bytes = Buffer.from(envelope.license, 'utf8');
    bytes[index] = bytes[index] === 0x41 ? 0x42 : 0x41; // 'A' / 'B' vẫn là ký tự base64url
    const tampered = { ...envelope, license: bytes.toString('utf8') };

    expect(tampered.license).not.toBe(envelope.license);
    expect(verifyWith(tampered, keys)).toBe(false);
  });

  it('fails verification when the last byte of the license changes', () => {
    const envelope = signer.sign(PAYLOAD);
    const last = envelope.license.at(-1);
    const tampered = {
      ...envelope,
      license: envelope.license.slice(0, -1) + (last === 'A' ? 'B' : 'A'),
    };
    expect(verifyWith(tampered, keys)).toBe(false);
  });

  it('fails verification when one byte of the payload changes (re-encoded license)', () => {
    const envelope = signer.sign(PAYLOAD);
    const forged = Buffer.from(JSON.stringify({ ...PAYLOAD, daysLeft: 3100 }), 'utf8').toString(
      'base64url',
    );
    expect(verifyWith({ ...envelope, license: forged }, keys)).toBe(false);
    expect(verifyWith({ ...envelope, license: flipDecodedByte(envelope.license, 10) }, keys)).toBe(
      false,
    );
  });

  it.each([0, 1, 31, 32, 62, 63])(
    'fails verification when byte %i of the signature changes',
    (index) => {
      const envelope = signer.sign(PAYLOAD);
      const tampered = { ...envelope, sig: flipDecodedByte(envelope.sig, index) };

      expect(tampered.sig).not.toBe(envelope.sig);
      expect(verifyWith(tampered, keys)).toBe(false);
    },
  );

  it('fails verification for a truncated signature', () => {
    const envelope = signer.sign(PAYLOAD);
    const short = Buffer.from(envelope.sig, 'base64url').subarray(0, 63).toString('base64url');
    expect(verifyWith({ ...envelope, sig: short }, keys)).toBe(false);
  });

  it('exposes {kid, publicKey}: 44-character base64 of the 32-byte key, never the private key', () => {
    const info = signer.publicKey();

    expect(info).toEqual({ kid: 'k1', publicKey });
    expect(Object.keys(info)).toEqual(['kid', 'publicKey']);
    expect(info.publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(info.publicKey, 'base64')).toHaveLength(32);
    // Không có trường nào (kể cả khi serialize) mang khóa bí mật.
    expect(JSON.stringify(signer)).toBe('{}');
    expect(Object.keys(signer)).toEqual([]);
  });

  describe('key rotation (k1 → k2)', () => {
    const k1 = signerFor('k1');
    const k2 = signerFor('k2');
    const bothKeys = { k1: k1.publicKey, k2: k2.publicKey };

    it('verifies envelopes of both kids with the embedded map {k1, k2}', () => {
      const before = k1.signer.sign(PAYLOAD);
      const after = k2.signer.sign({ ...PAYLOAD, daysLeft: 30 });

      expect(before.kid).toBe('k1');
      expect(after.kid).toBe('k2');
      expect(k2.signer.publicKey()).toEqual({ kid: 'k2', publicKey: k2.publicKey });
      expect(verifyWith(before, bothKeys)).toBe(true);
      expect(verifyWith(after, bothKeys)).toBe(true);
    });

    it('fails when the kid points at the other key or is unknown', () => {
      const after = k2.signer.sign(PAYLOAD);
      const before = k1.signer.sign(PAYLOAD);

      expect(verifyWith({ ...after, kid: 'k1' }, bothKeys)).toBe(false);
      expect(verifyWith({ ...before, kid: 'k2' }, bothKeys)).toBe(false);
      expect(verifyWith({ ...after, kid: 'k3' }, bothKeys)).toBe(false);
      expect(verifyWith(after, { k1: k1.publicKey })).toBe(false);
    });
  });
});
