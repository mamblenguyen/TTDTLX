import { MODULE_PAGES, SCHEDULER_PAGES } from './qldt/menu-data.ts';
import type { Me } from '@/types/auth';

/** Phân quyền theo vai trò: logic thuần (không truy cập mạng) nên dùng được ở cả máy chủ lẫn trình duyệt. */
export const isStudent = (m: Me | null): boolean => !!m && m.role === 'hoc_vien';
export const isAdmin = (m: Me | null): boolean => !!m && m.role === 'admin';
export const isScheduler = (m: Me | null): boolean => !!m && m.role === 'sap_lich';
export const isOffice = (m: Me | null): boolean => isAdmin(m) || isScheduler(m);
export const isSuperAdmin = (m: Me | null): boolean => !!m && m.role === 'admin' && m.superAdmin;
export const needsModule = (slug: string): boolean => MODULE_PAGES.includes(slug);

/** Quyền vào một mô-đun: Sắp lịch theo danh sách trang; còn lại theo `access` do API tính. */
export function canAccessModule(m: Me | null, slug: string): boolean {
  if (!m || isStudent(m)) return false;
  if (isScheduler(m)) return (m.schedulerPages ?? SCHEDULER_PAGES).includes(slug);
  return m.access.includes(slug);
}

export function roleLabel(m: Me | null): string {
  if (isAdmin(m)) return isSuperAdmin(m) ? 'Quản trị viên cấp cao' : 'Quản trị viên';
  if (isScheduler(m)) return 'Sắp lịch';
  if (isStudent(m)) return 'Học viên';
  return 'Giáo viên';
}
