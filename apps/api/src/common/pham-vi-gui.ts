import { TestEnv, testAllowsStudent } from './test-env';
import { tamDungCua } from './tam-dung-tin';
import { nowVN } from './time';

/**
 * Học viên nào được nhận việc / tin Zalo do hệ thống tự tạo (API 1, API 6, webhook n8n). Hàm thuần.
 *  - Hạng A, A1: không bao giờ.
 *  - Môi trường thử đang bật: chỉ hồ sơ trong danh sách thử (không xét ngày nhập).
 *  - Môi trường thử tắt: nếu CMS đặt "Chỉ gửi cho học viên nhập từ ngày" thì chỉ hồ sơ nhập (tạo) từ đầu ngày đó, giờ Việt Nam.
 *  - Nhân viên đang tạm dừng tin của học viên này (hồ sơ → khung "Tin Zalo"): không gửi cho tới khi hết hạn hoặc được bật lại.
 * Chỉ chặn tin GỬI RA; học viên nhắn hỏi thì các API tra cứu vẫn trả lời bình thường.
 */
export const HANG_KHONG_ZALO = ['A', 'A1'];
export const laHangA = (license: string | null | undefined): boolean => HANG_KHONG_ZALO.includes(String(license ?? '').trim().toUpperCase());
/** Điều kiện Prisma: bỏ hạng A, A1 (hồ sơ chưa ghi hạng vẫn tính). */
export const KHONG_HANG_A = { OR: [{ licenseClass: null }, { licenseClass: { notIn: HANG_KHONG_ZALO } }] };
export const dauNgayVN = (ngay: string): Date => new Date(ngay + 'T00:00:00+07:00');
export const nhapTuNgay = (tuNgay: string, createdAt: Date): boolean => !tuNgay || createdAt.getTime() >= dauNgayVN(tuNgay).getTime();
export interface HocVienGui { id: number; licenseClass: string | null; createdAt: Date; /** Để biết có đang tạm dừng tin không. */ data: unknown }
export const duocGuiZalo = (st: HocVienGui, env: TestEnv, tuNgay: string): boolean => !laHangA(st.licenseClass) && !tamDungCua(st.data, nowVN().date) && (env.enabled ? testAllowsStudent(env, st.id) : nhapTuNgay(tuNgay, st.createdAt));
