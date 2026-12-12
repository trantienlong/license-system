import { ErrorCode, RECEIPT_IMAGE_TYPE_MESSAGE } from '@license-system/shared';
import { Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import type { FileStorage } from '../files/file-storage';
import { ReceiptImageService } from './receipt-image.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const WEBP = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x01\x02', 'latin1');
const UUID_KEY = /^receipts\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\./;

function setup() {
  const storage = {
    put: jest.fn((): Promise<void> => Promise.resolve()),
    get: jest.fn(),
    delete: jest.fn((): Promise<void> => Promise.resolve()),
  };
  const service = new ReceiptImageService(storage as unknown as FileStorage);
  return { service, storage };
}

function file(buffer: Buffer) {
  return { buffer, size: buffer.length };
}

describe('ReceiptImageService.run', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs the work with no key and stores nothing without a file', async () => {
    const { service, storage } = setup();
    const work = jest.fn(() => Promise.resolve('done'));

    await expect(service.run(undefined, work)).resolves.toBe('done');

    expect(work).toHaveBeenCalledWith(null);
    expect(storage.put).not.toHaveBeenCalled();
  });

  it.each([
    ['text', Buffer.from('not an image, named .png')],
    ['GIF', Buffer.from('GIF89a\x01\x00', 'latin1')],
    ['empty', Buffer.alloc(0)],
  ])(
    'answers 400 on receiptImage for %s, storing nothing and not running the work',
    async (_n, data) => {
      const { service, storage } = setup();
      const work = jest.fn();

      const err = await service.run(file(data), work).catch((e: unknown) => e);

      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).getStatus()).toBe(400);
      expect((err as AppException).code).toBe(ErrorCode.VALIDATION_ERROR);
      expect((err as AppException).details).toEqual({
        fields: [{ field: 'receiptImage', message: RECEIPT_IMAGE_TYPE_MESSAGE }],
      });
      expect(storage.put).not.toHaveBeenCalled();
      expect(work).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['PNG', PNG, 'png'],
    ['JPEG', JPEG, 'jpg'],
    ['WebP', WEBP, 'webp'],
  ])(
    'stores a %s under receipts/<uuid>.%s before running the work with that key',
    async (_n, data, ext) => {
      const { service, storage } = setup();
      const order: string[] = [];
      storage.put.mockImplementation(() => {
        order.push('put');
        return Promise.resolve();
      });
      const work = jest.fn((key: string | null) => {
        order.push('work');
        return Promise.resolve(key);
      });

      const key = await service.run(file(data), work);

      expect(key).toMatch(UUID_KEY);
      expect(key!.endsWith(`.${ext}`)).toBe(true);
      expect(storage.put).toHaveBeenCalledWith(key, data);
      expect(order).toEqual(['put', 'work']);
      expect(storage.delete).not.toHaveBeenCalled();
    },
  );

  it('gives each upload its own key', async () => {
    const { service } = setup();
    const echo = (key: string | null) => Promise.resolve(key);
    const first = await service.run(file(PNG), echo);
    const second = await service.run(file(PNG), echo);
    expect(first).not.toBe(second);
  });

  it('deletes the stored file and rethrows the error of the work', async () => {
    const { service, storage } = setup();
    const failure = new AppException(422, ErrorCode.DISCOUNT_EXHAUSTED);

    const err = await service
      .run(file(PNG), () => Promise.reject(failure))
      .catch((e: unknown) => e);

    expect(err).toBe(failure);
    const [[key]] = storage.put.mock.calls as unknown as [[string]];
    expect(storage.delete).toHaveBeenCalledWith(key);
  });

  it('still rethrows the error of the work when deleting fails, logging a warning', async () => {
    const { service, storage } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    storage.delete.mockRejectedValue(new Error('disk gone'));
    const failure = new Error('db down');

    await expect(service.run(file(JPEG), () => Promise.reject(failure))).rejects.toBe(failure);

    expect(storage.delete).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('disk gone'));
  });
});

describe('ReceiptImageService.read (Story 2.12)', () => {
  it.each([
    ['PNG', PNG, 'image/png'],
    ['JPEG', JPEG, 'image/jpeg'],
    ['WebP', WEBP, 'image/webp'],
  ])('returns the stored %s bytes with their type from the magic bytes', async (_n, data, type) => {
    const { service, storage } = setup();
    storage.get.mockResolvedValue(data);

    await expect(service.read('receipts/a.jpg')).resolves.toEqual({ data, contentType: type });
    expect(storage.get).toHaveBeenCalledWith('receipts/a.jpg');
  });

  it('returns null when the file is gone', async () => {
    const { service, storage } = setup();
    storage.get.mockResolvedValue(null);

    await expect(service.read('receipts/gone.png')).resolves.toBeNull();
  });

  it.each([
    ['text', Buffer.from('not an image')],
    ['GIF', Buffer.from('GIF89a\x01\x00', 'latin1')],
    ['empty', Buffer.alloc(0)],
  ])('returns null when the stored bytes are %s, not an image', async (_n, data) => {
    const { service, storage } = setup();
    storage.get.mockResolvedValue(data);

    await expect(service.read('receipts/x.png')).resolves.toBeNull();
  });

  it('lets a storage error through', async () => {
    const { service, storage } = setup();
    const failure = new Error('disk gone');
    storage.get.mockRejectedValue(failure);

    await expect(service.read('receipts/x.png')).rejects.toBe(failure);
  });
});
