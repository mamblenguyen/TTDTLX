import { MODULES, ROLES, SCHEDULER_EXTRA_MODULES, SCHEDULER_PAGES } from '../common/constants';

export interface AuthUser {
  accountId: number; role: string; entityId: number; name: string; username: string;
  superAdmin: boolean; modulePermissions: string[] | null; /** Chi nhánh được làm việc (null = chưa cấu hình = chi nhánh mặc định). */ branchIds?: number[] | null;
}
export const isStudent = (u: AuthUser) => u.role === ROLES.STUDENT;
export const isAdmin = (u: AuthUser) => u.role === ROLES.ADMIN;
export const isScheduler = (u: AuthUser) => u.role === ROLES.SCHEDULER;
/** Quản trị viên hoặc Sắp lịch: nhân viên văn phòng (xếp lịch, xem mọi lớp). */
export const isOffice = (u: AuthUser) => isAdmin(u) || isScheduler(u);

/** Trang Sắp lịch được vào: danh sách cố định + các mục xe được cấp thêm. */
export const schedulerCanOpen = (u: AuthUser, slug: string) => SCHEDULER_PAGES.includes(slug) || (SCHEDULER_EXTRA_MODULES.includes(slug) && !!u.modulePermissions?.includes(slug));
/** Danh sách trang Sắp lịch của tài khoản này (cố định + mục xe được cấp). */
export const schedulerPagesOf = (u: AuthUser) => [...SCHEDULER_PAGES, ...SCHEDULER_EXTRA_MODULES.filter((s) => u.modulePermissions?.includes(s))];

/** Quyền vào 1 module/trang (chuyển từ daotaolaixe_qldt_co_quyen_module). */
export function canAccess(u: AuthUser, slug: string): boolean {
  if (isStudent(u)) return false;
  if (isScheduler(u)) return schedulerCanOpen(u, slug);
  if (u.superAdmin && isAdmin(u)) return true;
  if (u.role === ROLES.TEACHER && slug === 'lich-nghiep-vu') return true;
  if (u.modulePermissions === null) return isAdmin(u);
  return u.modulePermissions.includes(slug);
}
/** Trang cần quyền module? (các trang khác mọi nhân viên đều vào được, dữ liệu lọc theo phạm vi). */
export const isModulePage = (slug: string) => slug in MODULES;
/** Học viên chỉ vào các trang này. */
export const STUDENT_PAGES = ['dashboard', 'yeu-cau', 'thong-bao', 'diem-danh-qr', 'hop-dong', 'lich-ca-nhan', 'thanh-toan', 'tep-ho-so'];
export function canOpenPage(u: AuthUser, slug: string): boolean {
  if (isStudent(u)) return STUDENT_PAGES.includes(slug);
  if (isScheduler(u)) return schedulerCanOpen(u, slug);
  return isModulePage(slug) ? canAccess(u, slug) : true;
}
/** Quyền nhập/sửa học phí: có module học phí, hoặc Sắp lịch khi tạo hồ sơ mới. */
export const feeEditor = (u: AuthUser, studentId = 0) => canAccess(u, 'hoc-phi') || (isScheduler(u) && !studentId);
