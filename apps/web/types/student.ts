import type { ZaloOa } from '@/lib/zalo-oa';

/** Một dòng trong danh sách học viên (GET /api/students). */
export interface StudentItem {
  id: number; profileCode: string | null; fullName: string; licenseClass: string | null; phone: string | null;
  branch?: string; note?: string; /** Thời điểm nhập hồ sơ vào hệ thống (ISO). */ createdAt?: string; class: { name: string } | null; status: string; owner: { name: string } | null;
  tuitionTotal?: number; paid?: number;
  /** Chỉ người quản lý: học viên đủ điều kiện dự thi chưa (chỉ để xem). null = không áp dụng (trạng thái khác). */
  zaloOa?: ZaloOa;
  /** Chưa biết trường (khóa và hồ sơ đều chưa chọn) nên chưa được gửi link học online. */ thieuTruong?: boolean;
  exam?: { ready: boolean; missing: number } | null;
}
export interface StudentList { total: number; items: StudentItem[] }
