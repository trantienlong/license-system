import { Test, type TestingModule } from '@nestjs/testing';
import { SETTING_DEFAULTS, SETTING_GROUPS } from '../src/modules/settings/defaults';
import { SettingsModule } from '../src/modules/settings/settings.module';
import { SettingsService } from '../src/modules/settings/settings.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('SettingsService.get (e2e)', () => {
  let moduleRef: TestingModule;
  let settings: SettingsService;
  let prisma: PrismaService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SettingsModule],
    }).compile();
    settings = moduleRef.get(SettingsService);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  beforeEach(async () => {
    await prisma.setting.deleteMany();
  });

  it('covers the five groups', () => {
    expect(SETTING_GROUPS).toEqual(['company', 'bank', 'license', 'smtp', 'app']);
  });

  it.each(SETTING_GROUPS)('returns the defaults for %s when the table is empty', async (group) => {
    await expect(settings.get(group)).resolves.toEqual(SETTING_DEFAULTS[group]);
  });

  it('returns the FR-132 license defaults', async () => {
    await expect(settings.get('license')).resolves.toEqual({
      warnDays: 2,
      trialDays: 3,
      offlineGraceHours: 24,
      heartbeatIntervalMinutes: 5,
      sessionPolicy: 'KICK_OLD',
      defaultMaxDevices: 1,
      requireReceiptImage: false,
      transferCodePrefix: 'LIC',
    });
  });

  it('merges a partially stored group over the defaults', async () => {
    await prisma.setting.create({ data: { key: 'license', value: { warnDays: 5 } } });

    await expect(settings.get('license')).resolves.toEqual({
      ...SETTING_DEFAULTS.license,
      warnDays: 5,
    });
    await expect(settings.get('bank')).resolves.toEqual(SETTING_DEFAULTS.bank);
  });

  it('returns a fresh object each time', async () => {
    const empty = await settings.get('license');
    empty.warnDays = 99;
    await expect(settings.get('license')).resolves.toMatchObject({ warnDays: 2 });
    expect(SETTING_DEFAULTS.license.warnDays).toBe(2);

    await prisma.setting.create({ data: { key: 'license', value: { warnDays: 5 } } });
    const stored = await settings.get('license');
    stored.warnDays = 77;
    await expect(settings.get('license')).resolves.toMatchObject({ warnDays: 5 });
  });
});
