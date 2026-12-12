import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NONCE_BYTES, fingerprintOf, randomNonce, verifySignature } from '../src/crypto.ts';
import {
  base64Decode,
  base64Encode,
  base64UrlDecode,
  base64UrlEncode,
  utf8Decode,
} from '../src/encoding.ts';
import { CHECK_STATUSES, type VerifyEnvelopeOptions, verifyEnvelope } from '../src/envelope.ts';
import type { LicenseEnvelope } from '../src/types.ts';
import {
  buildPayload,
  flipChar,
  iso,
  signPayload,
  tamperLicense,
  wrongSignature,
} from './support/envelope-factory.ts';
import { FINGERPRINT, PUBLIC_KEYS, T0, k1, k2, k3 } from './support/harness.ts';

const NONCE = 'bm9uY2UtMTIzNDU2Nzg5MA';

const OPTIONS: VerifyEnvelopeOptions = {
  publicKeys: PUBLIC_KEYS,
  fingerprint: FINGERPRINT,
  expectedNonce: NONCE,
  allowedStatuses: CHECK_STATUSES,
};

function payload(fields: Partial<Parameters<typeof buildPayload>[0]> = {}) {
  return buildPayload({
    status: 'ACTIVE',
    nonce: NONCE,
    fingerprint: FINGERPRINT,
    serverTime: iso(T0),
    ...fields,
  });
}

function envelope(fields: Partial<Parameters<typeof buildPayload>[0]> = {}): LicenseEnvelope {
  return signPayload(k1, payload(fields));
}

/** Byte nhỏ trước (little-endian) 32 byte của một số. */
function toLe32(value: bigint): Uint8Array {
  const bytes = new Uint8Array(32);
  let rest = value;
  for (let i = 0; i < 32; i += 1) {
    bytes[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return bytes;
}

function fromLe(bytes: Uint8Array): bigint {
  let value = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    value = (value << 8n) | BigInt(bytes[i] ?? 0);
  }
  return value;
}

describe('verifyEnvelope', () => {
  it('envelope đúng ký k1 hoặc k2: trả payload', () => {
    expect(verifyEnvelope(envelope(), OPTIONS)).toEqual(payload());
    expect(verifyEnvelope(signPayload(k2, payload()), OPTIONS)).toEqual(payload());
  });

  it('kid không phải khóa riêng của publicKeys (kể cả thuộc tính kế thừa): thất bại', () => {
    expect(verifyEnvelope(signPayload(k3, payload()), OPTIONS)).toBeNull();
    for (const kid of ['__proto__', 'toString', 'constructor', 'hasOwnProperty', 'valueOf']) {
      expect(verifyEnvelope({ ...envelope(), kid }, OPTIONS)).toBeNull();
    }
  });

  it('khóa công khai phải là base64 chuẩn 32 byte', () => {
    const raw = base64Decode(k1.publicKey);
    expect(raw).not.toBeNull();
    const asBase64Url = base64UrlEncode(raw ?? new Uint8Array());
    const bad = [asBase64Url, base64Encode(new Uint8Array(31)), '', 'not base64'];
    for (const publicKey of bad) {
      expect(verifyEnvelope(envelope(), { ...OPTIONS, publicKeys: { k1: publicKey } })).toBeNull();
    }
  });

  it('sig phải là base64url 64 byte (không padding, không ký tự base64 chuẩn)', () => {
    const good = envelope();
    const sigBytes = base64UrlDecode(good.sig) ?? new Uint8Array();
    expect(sigBytes).toHaveLength(64);
    const variants = [
      base64Encode(sigBytes), // base64 chuẩn có padding
      base64UrlEncode(sigBytes.slice(0, 63)),
      base64UrlEncode(new Uint8Array([...sigBytes, 0])),
      `${good.sig}A`,
      '',
    ];
    for (const sig of variants) {
      expect(verifyEnvelope({ ...good, sig }, OPTIONS)).toBeNull();
    }
  });

  it('sửa 1 byte license, chữ ký của dữ liệu khác: thất bại', () => {
    expect(verifyEnvelope(tamperLicense(envelope()), OPTIONS)).toBeNull();
    expect(verifyEnvelope(wrongSignature(k1, envelope()), OPTIONS)).toBeNull();
    expect(verifyEnvelope({ ...envelope(), sig: flipChar(envelope().sig) }, OPTIONS)).toBeNull();
  });

  it('chữ ký biến dạng S + L (malleability) bị từ chối (RFC 8032 nghiêm ngặt)', () => {
    const good = envelope();
    const sig = base64UrlDecode(good.sig) ?? new Uint8Array();
    const L = 2n ** 252n + 27742317777372353535851937790883648493n;
    const malleable = new Uint8Array(64);
    malleable.set(sig.slice(0, 32), 0);
    malleable.set(toLe32(fromLe(sig.slice(32)) + L), 32);
    expect(verifyEnvelope({ ...good, sig: base64UrlEncode(malleable) }, OPTIONS)).toBeNull();
  });

  it('license không phải JSON, hoặc không phải UTF-8: thất bại dù chữ ký đúng', () => {
    const sign = (license: string): LicenseEnvelope => {
      const sig = base64UrlEncode(k1.sign(new TextEncoder().encode(license)));
      return { kid: 'k1', license, sig };
    };
    expect(
      verifyEnvelope(sign(base64UrlEncode(new TextEncoder().encode('not json'))), OPTIONS),
    ).toBeNull();
    expect(
      verifyEnvelope(sign(base64UrlEncode(new Uint8Array([0xff, 0xfe, 0x7b]))), OPTIONS),
    ).toBeNull();
    expect(verifyEnvelope(sign('***'), OPTIONS)).toBeNull();
  });

  it.each([
    ['v khác 1', { v: 2 }],
    ['thiếu serverTime', { serverTime: undefined }],
    ['serverTime không phải ISO', { serverTime: 'hôm nay' }],
    ['offlineValidUntil là số', { offlineValidUntil: 123 }],
    ['heartbeatSec là chuỗi', { heartbeatSec: '300' }],
    ['heartbeatSec bằng 0', { heartbeatSec: 0 }],
    ['update thiếu', { update: null }],
    [
      'announcements sai level',
      { announcements: [{ id: '1', title: 't', content: 'c', level: 'X' }] },
    ],
    ['warn không phải boolean', { warn: 'false' }],
  ])('payload sai kiểu (%s): thất bại', (_name, override) => {
    const bad = { ...payload(), ...override };
    expect(verifyEnvelope(signPayload(k1, bad), OPTIONS)).toBeNull();
  });

  it('nonce khác: thất bại; expectedNonce null (offline) thì bỏ qua so nonce', () => {
    const other = envelope({ nonce: 'b3RoZXItbm9uY2UtMDAwMA' });
    expect(verifyEnvelope(other, OPTIONS)).toBeNull();
    expect(verifyEnvelope(other, { ...OPTIONS, expectedNonce: null })).not.toBeNull();
  });

  it('dấu vân tay của máy khác: thất bại', () => {
    expect(verifyEnvelope(envelope({ fingerprint: 'f'.repeat(64) }), OPTIONS)).toBeNull();
  });

  it('status ngoài tập của endpoint: thất bại', () => {
    expect(verifyEnvelope(envelope({ status: 'DEVICE_LIMIT' }), OPTIONS)).toBeNull();
    expect(
      verifyEnvelope(envelope({ status: 'LOCKED' }), {
        ...OPTIONS,
        allowedStatuses: ['DEVICE_LIMIT'],
      }),
    ).toBeNull();
    expect(
      verifyEnvelope(envelope({ status: 'DEVICE_LIMIT' }), {
        ...OPTIONS,
        allowedStatuses: ['DEVICE_LIMIT'],
      }),
    ).not.toBeNull();
  });

  it('envelope không đúng hình dạng: thất bại, không ném', () => {
    for (const value of [null, undefined, 'x', 42, [], {}, { kid: 'k1', license: 1, sig: 'x' }]) {
      expect(verifyEnvelope(value, OPTIONS)).toBeNull();
    }
  });

  it('verifySignature nuốt mọi exception (độ dài sai) và trả false', () => {
    expect(verifySignature(new Uint8Array(10), new Uint8Array(1), new Uint8Array(10))).toBe(false);
    expect(
      verifySignature(new Uint8Array(64), new Uint8Array(1), new Uint8Array(32).fill(255)),
    ).toBe(false);
  });
});

describe('dấu vân tay, nonce, mã hóa', () => {
  it('fingerprintOf = sha256(utf8(appSalt + rawId)) hex chữ thường 64 ký tự', () => {
    const salt = 'muối-ứng-dụng:';
    const rawId = 'B3F0C2E1-1234-5678-9ABC-DEF012345678';
    const expected = createHash('sha256')
      .update(salt + rawId, 'utf8')
      .digest('hex');
    expect(fingerprintOf(salt, rawId)).toBe(expected);
    expect(fingerprintOf(salt, rawId)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('randomNonce: base64url không padding của 16 byte (khớp CLIENT_NONCE_PATTERN)', () => {
    const nonce = randomNonce((n) => new Uint8Array(n).fill(0xff));
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{21}[AQgw]$/);
    expect(base64UrlDecode(nonce)).toEqual(new Uint8Array(NONCE_BYTES).fill(0xff));
    expect(() => randomNonce((n) => new Uint8Array(n - 1))).toThrow(TypeError);
  });

  it('base64url giải mã nghiêm ngặt', () => {
    expect(base64UrlDecode('AA')).toEqual(new Uint8Array([0]));
    expect(base64UrlDecode('AB')).toBeNull(); // bit thừa khác 0
    expect(base64UrlDecode('AA==')).toBeNull(); // padding
    expect(base64UrlDecode('A')).toBeNull(); // độ dài % 4 = 1
    expect(base64UrlDecode('a+b/')).toBeNull(); // ký tự base64 chuẩn
    expect(base64UrlDecode('-_8')).toEqual(new Uint8Array([0xfb, 0xff]));
  });

  it('base64 chuẩn giải mã nghiêm ngặt', () => {
    expect(base64Decode('+/8=')).toEqual(new Uint8Array([0xfb, 0xff]));
    expect(base64Decode('+/8')).toBeNull(); // thiếu padding
    expect(base64Decode('-_8=')).toBeNull(); // ký tự base64url
    expect(base64Decode('+/9=')).toBeNull(); // bit thừa khác 0
  });

  it('utf8Decode trả null với byte không hợp lệ', () => {
    expect(utf8Decode(new TextEncoder().encode('Tiếng Việt'))).toBe('Tiếng Việt');
    expect(utf8Decode(new Uint8Array([0xc3]))).toBeNull();
  });
});
