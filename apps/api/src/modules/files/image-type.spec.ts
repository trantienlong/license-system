import { detectImageType } from './image-type';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

describe('detectImageType', () => {
  it('detects PNG, JPEG and WebP by their magic bytes', () => {
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(PNG.subarray(0, 8))).toBe('image/png');
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(JPEG.subarray(0, 3))).toBe('image/jpeg');
    expect(detectImageType(new Uint8Array(JPEG))).toBe('image/jpeg');
    expect(detectImageType(WEBP)).toBe('image/webp');
    expect(detectImageType(WEBP.subarray(0, 12))).toBe('image/webp');
    expect(detectImageType(new Uint8Array(WEBP))).toBe('image/webp');
  });

  it.each([
    ['empty', Buffer.alloc(0)],
    ['text', Buffer.from('hello, this is not an image')],
    ['GIF', Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1')],
    ['a RIFF file of another form (WAVE)', Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1')],
    ['a truncated WebP header', WEBP.subarray(0, 11)],
    ['WEBP without RIFF', Buffer.from('RIFX\x24\x00\x00\x00WEBPVP8 ', 'latin1')],
    ['a truncated PNG signature', PNG.subarray(0, 7)],
    ['a truncated JPEG signature', JPEG.subarray(0, 2)],
    [
      'a PNG signature with one wrong byte',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b]),
    ],
    ['a PNG signature not at the start', Buffer.concat([Buffer.from([0]), PNG])],
  ])('returns null for %s', (_name, data) => {
    expect(detectImageType(data)).toBeNull();
  });
});
