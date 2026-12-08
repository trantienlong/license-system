import { Module } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { FILE_STORAGE } from './file-storage';
import { LocalFileStorage } from './local-file-storage';

/** `FileStorage` bản local, lưu dưới `UPLOAD_DIR` (architecture mục 4, `files/`). */
@Module({
  providers: [
    {
      provide: FILE_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) => new LocalFileStorage(env.UPLOAD_DIR),
    },
  ],
  exports: [FILE_STORAGE],
})
export class FilesModule {}
