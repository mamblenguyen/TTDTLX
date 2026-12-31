import { dmyHmVN } from './format.ts';

/** Trạng thái quan tâm Zalo OA của một học viên (API trả kèm hồ sơ và danh sách học viên). */
export interface ZaloOa { trang_thai: 'quan_tam' | 'bo' | 'chua'; zalo_id: string; quan_tam_luc: string | null; bo_quan_tam_luc: string | null; quan_tam_cap_nhat: string | null }
export const ZALO_LOC: [string, string][] = [['quan_tam', 'Đã quan tâm Zalo trung tâm'], ['bo', 'Đã bỏ quan tâm Zalo trung tâm'], ['chua', 'Chưa quan tâm / chưa gắn Zalo']];
export const ZALO_NHAN = { quan_tam: 'Đã quan tâm', bo: 'Bỏ quan tâm', chua: 'Chưa' } as const;
export const ZALO_MAU = { quan_tam: 'ok', bo: 'warn', chua: 'neutral' } as const;

/** Câu hiện trên hồ sơ, vd. "Đã quan tâm (từ 30/12/2026 10:52)". Hồ sơ gắn Zalo từ trước khi hệ thống lưu giờ thì ghi "chưa rõ ngày". */
export function zaloOaCau(z: ZaloOa | null | undefined): string {
  if (!z || z.trang_thai === 'chua') return 'Chưa quan tâm / chưa gắn Zalo';
  if (z.trang_thai === 'bo') return `Đã bỏ quan tâm (${z.bo_quan_tam_luc ? `từ ${dmyHmVN(z.bo_quan_tam_luc)}` : 'chưa rõ ngày'})`;
  const lai = z.bo_quan_tam_luc && z.quan_tam_luc ? `, từng bỏ quan tâm ${dmyHmVN(z.bo_quan_tam_luc)}` : '';
  return `Đã quan tâm (${z.quan_tam_luc ? `từ ${dmyHmVN(z.quan_tam_luc)}` : 'chưa rõ ngày'}${lai})`;
}

/** Đăng ký xong hết (mọi buổi đều được nhận) thì trang mới tự quay về Zalo; còn buổi lỗi thì ở lại để học viên đọc lý do và chọn lại. */
export const dangKyXongHet = (results: { ok: boolean }[] | null): boolean => !!results?.length && results.every((r) => r.ok);
