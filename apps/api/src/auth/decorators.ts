import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { AuthUser } from './access';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Yêu cầu quyền module/trang (xem canAccess). Có thể liệt kê nhiều: chỉ cần đạt một. */
export const ACCESS = 'access';
export const Access = (...slugs: string[]) => SetMetadata(ACCESS, slugs);
export const OFFICE = 'office';
/** Chỉ quản trị viên hoặc Sắp lịch. */
export const OfficeOnly = () => SetMetadata(OFFICE, true);
export const ADMIN_ONLY = 'adminOnly';
export const AdminOnly = () => SetMetadata(ADMIN_ONLY, true);
export const STAFF_ONLY = 'staffOnly';
/** Mọi nhân viên (không gồm học viên). */
export const StaffOnly = () => SetMetadata(STAFF_ONLY, true);
export const STUDENT_ONLY = 'studentOnly';
export const StudentOnly = () => SetMetadata(STUDENT_ONLY, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);
