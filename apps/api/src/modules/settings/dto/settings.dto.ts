import {
  bankSettingsSchema,
  companySettingsSchema,
  licenseSettingsSchema,
  smtpSettingsSchema,
} from '@license-system/shared';
import { createZodDto } from 'nestjs-zod';

export { bankSettingsSchema, companySettingsSchema, licenseSettingsSchema, smtpSettingsSchema };

/** Body của `PUT /settings/company`. */
export class CompanySettingsDto extends createZodDto(companySettingsSchema) {}

/** Body của `PUT /settings/bank`. */
export class BankSettingsDto extends createZodDto(bankSettingsSchema) {}

/** Body của `PUT /settings/license`. */
export class LicenseSettingsDto extends createZodDto(licenseSettingsSchema) {}

/** Body của `PUT /settings/smtp`. */
export class SmtpSettingsDto extends createZodDto(smtpSettingsSchema) {}
