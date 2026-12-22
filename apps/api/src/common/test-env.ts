/** Môi trường thử: khi BẬT, tin gửi ra ngoài (Zalo, email, SMS, hàng đợi "Cần báo Zalo", việc cho n8n) chỉ dành cho các hồ sơ thử đã liệt kê. Hàm thuần. */
import { parseHvIds } from './notify-schedule';

export const TEST_ENV_KEY = 'test_env';
export interface TestEnv {
  enabled: boolean;
  /** Các hv_id (base36) được phép nhận tin khi đang bật môi trường thử; cách nhau dấu phẩy. */
  hoSo: string;
  /** Bật thì CHẶN CẢ thông báo đẩy vào ứng dụng của học viên không nằm trong danh sách (mặc định chỉ chặn Zalo, email, SMS và hàng đợi). */
  chanPush: boolean;
}
export const TEST_ENV_DEFAULT: TestEnv = { enabled: false, hoSo: '', chanPush: false };

export function normalizeTestEnv(raw: unknown): TestEnv {
  const r: any = raw && typeof raw === 'object' ? raw : {};
  return { enabled: r.enabled === true || r.enabled === 'true' || r.enabled === 1 || r.enabled === '1' || r.enabled === 'on', hoSo: parseHvIds(r.hoSo).join(','), chanPush: r.chanPush === true || r.chanPush === 'true' || r.chanPush === 1 || r.chanPush === '1' || r.chanPush === 'on' };
}
export const testIds = (env: TestEnv): string[] => parseHvIds(env.hoSo);
/** Học viên (theo id số) có được nhận tin ra ngoài không: môi trường thử tắt thì ai cũng được; bật thì chỉ hồ sơ trong danh sách. */
export const testAllowsStudent = (env: TestEnv, studentId: number): boolean => !env.enabled || testIds(env).includes(Number(studentId).toString(36));
/** Việc / buổi của n8n (theo hv_id dạng base36) có được trả không. */
export const testAllowsHv = (env: TestEnv, hvId: string): boolean => !env.enabled || testIds(env).includes(String(hvId).toLowerCase());
/** Việc nhóm nhân viên (không có hv_id): chỉ cho tin do nút "Gửi thử" tạo (nội dung có dấu "(THỬ)"). */
export const testAllowsGroupText = (env: TestEnv, text: string): boolean => !env.enabled || text.includes('(THỬ)');
