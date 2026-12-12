import { Controller, Delete, Get, HttpCode, HttpStatus, Param, UseGuards } from '@nestjs/common';
import {
  type AdminMe,
  type CustomerDeviceItem,
  type CustomerSessionItem,
} from '@license-system/shared';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { JwtAdminGuard } from '../../common/auth/jwt-admin.guard';
import { RolesGuard } from '../../common/auth/roles.guard';
import { CustomerDevicesService } from './customer-devices.service';

/**
 * Thiết bị và phiên phần mềm của một khách (`/api/admin/customers/:id/devices|sessions`, Story 3.7,
 * architecture 7.1): ADMIN và STAFF theo phạm vi. Khách ngoài phạm vi, đã xóa, không tồn tại, id sai
 * dạng, hoặc thiết bị / phiên không thuộc khách: 404 `NOT_FOUND`. Gỡ máy, đá phiên thành công (hoặc
 * máy đã gỡ, phiên đã kết thúc): 204 không thân.
 */
@Controller('admin/customers/:id')
@UseGuards(JwtAdminGuard, RolesGuard)
export class CustomerDevicesController {
  constructor(private readonly devices: CustomerDevicesService) {}

  /** Mọi thiết bị của khách, kể cả đã gỡ; máy đang dùng trước. */
  @Get('devices')
  listDevices(@Param('id') id: string, @CurrentUser() me: AdminMe): Promise<CustomerDeviceItem[]> {
    return this.devices.listDevices(id, me);
  }

  /** Gỡ máy: thu hồi thiết bị và kết thúc các phiên đang mở trên máy đó (`DEVICE_REVOKED`). */
  @Delete('devices/:deviceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeDevice(
    @Param('id') id: string,
    @Param('deviceId') deviceId: string,
    @CurrentUser() me: AdminMe,
  ): Promise<void> {
    return this.devices.revokeDevice(id, deviceId, me);
  }

  /** Các phiên đang mở của khách. */
  @Get('sessions')
  listSessions(
    @Param('id') id: string,
    @CurrentUser() me: AdminMe,
  ): Promise<CustomerSessionItem[]> {
    return this.devices.listSessions(id, me);
  }

  /** Đá một phiên đang mở (`REVOKED_BY_ADMIN`); thiết bị giữ nguyên. */
  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeSession(
    @Param('id') id: string,
    @Param('sessionId') sessionId: string,
    @CurrentUser() me: AdminMe,
  ): Promise<void> {
    return this.devices.revokeSession(id, sessionId, me);
  }
}
