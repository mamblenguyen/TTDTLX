import { createHash } from 'crypto';
import { NOTICE_SKIP_TYPES } from './n8n-jobs';
import type { School } from './schools';
import type { QueueItem } from './zalo-queue';

/**
 * Tin "link học online 120 giờ" gửi khi đã xác định được trường của học viên (trường của khóa, chưa có thì trường trong hồ sơ).
 * Quy tắc thuần, không đụng CSDL.
 */
export const LMS_TITLE = 'Học lý thuyết online 120 giờ';
/** Hồ sơ chưa vào học: xếp khóa rồi thì link gửi sau khi chuyển "Đang học". */
export const CHUA_VAO_HOC = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'];
const KEY = /^lms-khoa-(\d+)-(\d+)-(\d+)$/;
export const khoaLinkKey = (studentId: number, schoolId: number, lan: number) => `lms-khoa-${studentId}-${schoolId}-${lan}`;
/** Mã trường trong khóa tin; 0 nếu không phải tin gửi theo khóa. */
export const truongCuaKey = (key: string): number => Number(KEY.exec(String(key ?? ''))?.[2] ?? 0);

export interface TinLmsCu { sourceKey: string | null; message: string | null }
/** Học viên đã được gửi link của trường này chưa: xét tin link GẦN NHẤT (gửi theo khóa hoặc nhân viên bấm gửi). Sửa link của trường không làm gửi lại cả khóa. */
export function daCoLink(cu: TinLmsCu[], schoolId: number, link: string): boolean {
  const last = cu[cu.length - 1];
  return !!last && dungTruong(last, schoolId, link);
}
/** Tin này là link của trường đang xét: cùng trường, hoặc cùng link (hai trường dùng chung một link thì không gửi lại). */
export const dungTruong = (x: TinLmsCu, schoolId: number, link: string): boolean => truongCuaKey(x.sourceKey ?? '') === schoolId || dongTin(x.message, 'Link học') === link;
/** Giá trị của một dòng "Nhãn: giá trị" trong tin link; '' nếu không có. */
export function dongTin(message: string | null | undefined, nhan: string): string {
  const l = String(message ?? '').split('\n').map((x) => x.trim()).find((x) => x.startsWith(nhan + ': '));
  return l ? l.slice(nhan.length + 2).trim() : '';
}
/** Lượt gửi kế tiếp của trường này (khóa tin không trùng với tin cũ). */
export const lanKe = (cu: TinLmsCu[], schoolId: number): number => 1 + Math.max(0, ...cu.map((x) => { const m = KEY.exec(x.sourceKey ?? ''); return m && Number(m[2]) === schoolId ? Number(m[3]) : 0; }));

export interface KetQuaLink { /** Tin n8n tự gửi. */ gui: number; /** Tin vào "Cần báo Zalo" để nhân viên gửi tay (hồ sơ ngoài phạm vi gửi tự động). */ tay: number; /** Chưa chuyển "Đang học". */ cho: number; /** Loại tin đang tắt nên chưa gửi. */ tat: number; /** Chương trình học không có phần học online 120 giờ. */ khongCo: number }
/** Câu báo cho nhân viên sau khi lưu lớp hoặc hồ sơ (rỗng nếu không có gì để báo). */
export function cauLink(k: KetQuaLink): string {
  return [
    k.gui ? `Link học online sẽ gửi cho ${k.gui} học viên vào khoảng 8h05 sáng kế tiếp.` : '',
    k.tay ? `${k.tay} học viên không thuộc diện gửi tự động: tin link nằm ở mục "Cần báo Zalo" để nhân viên gửi.` : '',
    k.cho ? `${k.cho} học viên chưa chuyển "Đang học": link sẽ gửi sau khi chuyển.` : '',
    k.tat ? `Loại tin "Link học online" đang tắt nên chưa tự gửi cho ${k.tat} học viên. Cần gửi ngay thì bấm nút gửi link ở trang Tiến độ của học viên.` : '',
    k.khongCo ? `${k.khongCo} học viên không có phần học online 120 giờ trong chương trình nên không gửi link.` : '',
  ].filter(Boolean).map((x) => ' ' + x).join('');
}

/** Dấu nhận ra tin gửi link trong `du_lieu.loai_tin` của việc thong_bao (n8n gửi nguyên tin qua OA, không dùng mẫu ZBS tiến độ). */
export const LOAI_TIN_LINK = 'link_treo_gio';
export const laTinLink = (x: { title?: string; tieu_de?: string }): boolean => (x.title ?? x.tieu_de) === LMS_TITLE;
/** Phần đánh dấu thêm vào du_lieu, lấy từ chính nội dung tin để hai bên không lệch nhau. `mat_khau` chỉ có khi tin có mật khẩu. */
export function duLieuLink(message: string, schools: School[], key = ''): { loai_tin: string; truong: string; link: string; ten_dang_nhap: string; mat_khau?: string } {
  const link = dongTin(message, 'Link học'), mk = dongTin(message, 'Mật khẩu mặc định'), id = truongCuaKey(key);
  const t = schools.find((s) => s.id === id) ?? schools.find((s) => !!s.link && s.link === link);
  return { loai_tin: LOAI_TIN_LINK, truong: t?.name ?? '', link, ten_dang_nhap: dongTin(message, 'Tài khoản'), ...(mk ? { mat_khau: mk } : {}) };
}

/**
 * Việc thong_bao của một dòng "Cần báo Zalo" chia làm hai: tin gửi link đi riêng (`link`), các tin còn lại gộp chung (`khac`).
 * Mã việc tính theo tin GỐC đang lưu. Tin link giữ mã cũ dù đã quá hạn gửi, để lý do n8n báo bỏ qua không mất.
 */
export type NhomThongBao = 'khac' | 'link';
export const nhomCua = (x: QueueItem): NhomThongBao => (laTinLink(x) ? 'link' : 'khac');
export const hashTin = (keys: string[]): string => createHash('md5').update(keys.join('|')).digest('hex').slice(0, 8);
export function tinCuaNhom(raw: unknown, nhom: NhomThongBao, sinceMs: number): QueueItem[] {
  return (Array.isArray(raw) ? (raw as QueueItem[]) : []).filter((x) => x && !NOTICE_SKIP_TYPES.includes(x.type) && nhomCua(x) === nhom && (nhom === 'link' || Date.parse(x.at) >= sinceMs));
}
export const maThongBao = (hv: string, taskId: number, tin: QueueItem[]): string => `thong_bao:${hv}:${taskId}-${hashTin(tin.map((x) => x.key))}`;

/** Ngày học viên nhận tin link gần nhất của trường đang học (`nhan`: khóa tin → lúc nhận); chưa xác định trường thì tính mọi tin link. null = chưa nhận. */
export function ngayNhanLink(cu: TinLmsCu[], nhan: Map<string, Date>, school: { id: number; link: string } | null): Date | null {
  const ds = cu.filter((x) => !school || dungTruong(x, school.id, school.link)).map((x) => nhan.get(x.sourceKey ?? '')).filter((x): x is Date => !!x);
  return ds.length ? new Date(Math.max(...ds.map((x) => x.getTime()))) : null;
}
