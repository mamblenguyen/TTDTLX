/** Phạm vi chi nhánh: phần thuần (không đụng DB) để kiểm thử. */
import { BranchScope } from './request-context';

export interface BranchInfo { id: number; status: string }

/** Chi nhánh mặc định = chi nhánh tạo sớm nhất (id nhỏ nhất). */
export const defaultBranchId = (branches: BranchInfo[]): number => (branches.length ? Math.min(...branches.map((b) => b.id)) : 0);

/**
 * Tính phạm vi của người dùng.
 * - Giáo viên, học viên: không lọc (giáo viên chỉ lọc theo lớp phụ trách ở nơi khác); chi nhánh ghi nhận = chi nhánh làm việc đầu tiên.
 * - Quản trị cấp cao: thấy tất cả; Quản trị viên / Sắp lịch: chỉ chi nhánh trong `userBranchIds` (chưa cấu hình = mặc định).
 * - `selected` (bộ lọc trên thanh menu) chỉ có tác dụng trong phạm vi được phép; rỗng hoặc chọn hết = không lọc thêm.
 * - Chưa có chi nhánh nào = fail-open (không lọc).
 */
export function resolveBranchScope(o: { branches: BranchInfo[]; role: string; superAdmin: boolean; userBranchIds: number[] | null; selected: number[] }): BranchScope {
  const { branches, role, superAdmin, userBranchIds } = o;
  if (!branches.length) return { ids: null, current: 0, allowed: null };
  const all = branches.map((b) => b.id), def = defaultBranchId(branches);
  const mine = userBranchIds && userBranchIds.length ? userBranchIds.filter((x) => all.includes(x)) : [];
  const withDefault = (ids: number[]) => (ids.includes(def) ? [...ids, 0] : ids);
  if (role === 'hoc_vien') return { ids: null, current: def, allowed: null };
  if (role === 'giao_vien') return { ids: null, current: mine[0] ?? def, allowed: null };
  const isSuper = role === 'admin' && superAdmin;
  const allowed = isSuper ? all : (mine.length ? mine : [def]);
  const sel = [...new Set(o.selected)].filter((x) => allowed.includes(x));
  const effective = sel.length && sel.length < allowed.length ? sel : allowed;
  const unrestricted = isSuper && effective.length === all.length;
  const current = sel.length === 1 ? sel[0] : allowed.includes(def) ? def : allowed[0];
  return { ids: unrestricted ? null : withDefault(effective), current, allowed: isSuper ? null : allowed };
}

/** Điều kiện Prisma `branchId`: chi nhánh mặc định gồm cả bản ghi chưa gán (0). */
export const branchCond = (ids: number[]) => ({ branchId: { in: ids } });
