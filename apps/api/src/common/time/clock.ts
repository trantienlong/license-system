import { Global, Module } from '@nestjs/common';

/** Nguồn thời gian inject được. Logic so thời gian (auth, khóa tạm, cache) đọc từ đây. */
export interface Clock {
  now(): Date;
}

/** Token inject `Clock`. E2E override bằng đồng hồ giả để tua giờ. */
export const CLOCK = Symbol('CLOCK');

export const systemClock: Clock = { now: () => new Date() };

@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }],
  exports: [CLOCK],
})
export class ClockModule {}
