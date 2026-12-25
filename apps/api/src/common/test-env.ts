/** Môi trường thử: khi BẬT, tin gửi ra ngoài (Zalo, email, SMS, hàng đợi "Cần báo Zalo", việc cho n8n) chỉ dành cho các hồ sơ thử đã liệt kê. Hàm thuần. */
import { parseHvIds } from './notify-schedule';

export const TEST_ENV_KEY = 'test_env';
export interface TestEnv {
  enabled: boolean;
  /** Các hv_id (base36) được phép nhận tin khi đang bật môi trường thử; cách nhau dấu phẩy. */
  hoSo: string;
  /** Bật thì CHẶN CẢ thông báo đẩy vào ứng dụng của học viên không nằm trong danh sách (mặc định chỉ chặn Zalo, email, SMS và hàng đợi). */
  chanPush: boolean;
  /**
   * Mở DAT để thử: các hv_id được bỏ qua điều kiện mở DAT (xong lý thuyết, xong sân thô, đủ treo giờ) để link chọn lịch DAT và API buổi trống / đổi buổi trả buổi DAT thật.
   * Chỉ nhận mã CÓ trong danh sách hồ sơ thử (hoSo); có hiệu lực cả khi môi trường thử đang tắt. Xóa mã khỏi ô là trả lại như cũ.
   */
  moDat: string;
}
export const TEST_ENV_DEFAULT: TestEnv = { enabled: false, hoSo: '', chanPush: false, moDat: '' };

export function normalizeTestEnv(raw: unknown): TestEnv {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  const hoSo = parseHvIds(r.hoSo);
  return { enabled: r.enabled === true || r.enabled === 'true' || r.enabled === 1 || r.enabled === '1' || r.enabled === 'on', hoSo: hoSo.join(','), chanPush: r.chanPush === true || r.chanPush === 'true' || r.chanPush === 1 || r.chanPush === '1' || r.chanPush === 'on', moDat: parseHvIds(r.moDat).filter((x) => hoSo.includes(x)).join(',') };
}
export const testIds = (env: TestEnv): string[] => parseHvIds(env.hoSo);
/** Hồ sơ thử được mở DAT (bỏ điều kiện xong lý thuyết, sân thô, treo giờ). */
export const testOpensDat = (env: TestEnv, studentId: number): boolean => { const hv = Number(studentId).toString(36); return parseHvIds(env.moDat).includes(hv) && testIds(env).includes(hv); };
/** Học viên (theo id số) có được nhận tin ra ngoài không: môi trường thử tắt thì ai cũng được; bật thì chỉ hồ sơ trong danh sách. */
export const testAllowsStudent = (env: TestEnv, studentId: number): boolean => !env.enabled || testIds(env).includes(Number(studentId).toString(36));
/** Việc / buổi của n8n (theo hv_id dạng base36) có được trả không. */
export const testAllowsHv = (env: TestEnv, hvId: string): boolean => !env.enabled || testIds(env).includes(String(hvId).toLowerCase());
/** Việc nhóm nhân viên (không có hv_id): chỉ cho tin do nút "Gửi thử" tạo (nội dung có dấu "(THỬ)"). */
export const testAllowsGroupText = (env: TestEnv, text: string): boolean => !env.enabled || text.includes('(THỬ)');
