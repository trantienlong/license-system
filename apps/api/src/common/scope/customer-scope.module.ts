import { Global, Module } from '@nestjs/common';
import { CustomerScopeService } from './customer-scope.service';

/**
 * Phạm vi dữ liệu theo vai trò (architecture 6.3, `common/scope`). Toàn cục để mọi module đụng tới
 * khách, đơn inject `CustomerScopeService` mà không phải import.
 */
@Global()
@Module({
  providers: [CustomerScopeService],
  exports: [CustomerScopeService],
})
export class CustomerScopeModule {}
