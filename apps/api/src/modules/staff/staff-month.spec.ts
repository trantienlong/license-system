import { vnMonthRange } from './staff-month';

describe('vnMonthRange', () => {
  it('starts at 00:00 VN on the 1st (17:00 UTC the day before) and ends at the next month', () => {
    expect(vnMonthRange(new Date('2026-12-15T05:00:00Z'))).toEqual({
      gte: new Date('2026-11-30T17:00:00.000Z'),
      lt: new Date('2026-12-31T17:00:00.000Z'),
    });
  });

  it('puts 00:00 VN on the 1st in the new month and one millisecond earlier in the old one', () => {
    expect(vnMonthRange(new Date('2026-11-30T17:00:00.000Z')).gte).toEqual(
      new Date('2026-11-30T17:00:00.000Z'),
    );
    expect(vnMonthRange(new Date('2026-11-30T16:59:59.999Z'))).toEqual({
      gte: new Date('2026-10-31T17:00:00.000Z'),
      lt: new Date('2026-11-30T17:00:00.000Z'),
    });
  });

  it('rolls December over to January of the next year', () => {
    expect(vnMonthRange(new Date('2026-12-31T18:00:00Z'))).toEqual({
      gte: new Date('2026-12-31T17:00:00.000Z'),
      lt: new Date('2027-01-31T17:00:00.000Z'),
    });
  });
});
