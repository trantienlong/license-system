import {
  appSettingsSchema,
  bankSettingsSchema,
  companySettingsSchema,
  licenseSettingsSchema,
  smtpSettingsSchema,
  smtpTestSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export {
  appSettingsSchema,
  bankSettingsSchema,
  companySettingsSchema,
  licenseSettingsSchema,
  smtpSettingsSchema,
  smtpTestSchema,
};

/** Body của `PUT /settings/company`. */
export class CompanySettingsDto extends createZodDto(companySettingsSchema) {}

/** Body của `PUT /settings/bank`. */
export class BankSettingsDto extends createZodDto(bankSettingsSchema) {}

/** Body của `PUT /settings/license`. */
export class LicenseSettingsDto extends createZodDto(licenseSettingsSchema) {}

/** Body của `PUT /settings/smtp`. */
export class SmtpSettingsDto extends createZodDto(smtpSettingsSchema) {}

/** Body của `PUT /settings/app` (Story 3.4). */
export class AppSettingsDto extends createZodDto(appSettingsSchema) {}

/** Body của `POST /settings/smtp/test`. */
export class SmtpTestDto extends createZodDto(smtpTestSchema) {}
