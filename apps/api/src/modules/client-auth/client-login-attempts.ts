import { Injectable } from '@nestjs/common';
import { LoginAttemptsService } from '../admin-auth/login-attempts.service';

/**
 * Bộ đếm đăng nhập phần mềm sai (architecture mục 11, FR-76; Story 3.2): cùng cách đếm với web admin
 * (5 lần sai / 15 phút theo `username + IP`, khóa 15 phút, trong bộ nhớ) nhưng là instance riêng.
 * Lớp con rỗng thay vì cung cấp lại `LoginAttemptsService` trong module mới: token DI riêng nên không
 * bao giờ dùng chung bộ đếm với web admin (sai ở phần mềm không khóa web admin và ngược lại), và
 * không phải sửa file của Story 1.4.
 */
@Injectable()
export class ClientLoginAttempts extends LoginAttemptsService {}
