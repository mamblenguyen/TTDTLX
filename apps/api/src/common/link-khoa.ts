/** Tin "link học online 120 giờ" gửi khi học viên được xếp vào khóa đã chọn trường: quy tắc thuần, không đụng CSDL. */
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
  const last = cu[cu.length - 1]; if (!last) return false;
  const t = truongCuaKey(last.sourceKey ?? '');
  return t ? t === schoolId : String(last.message ?? '').split('\n').some((l) => l.trim() === `Link học: ${link}`);
}
/** Lượt gửi kế tiếp của trường này (khóa tin không trùng với tin cũ). */
export const lanKe = (cu: TinLmsCu[], schoolId: number): number => 1 + Math.max(0, ...cu.map((x) => { const m = KEY.exec(x.sourceKey ?? ''); return m && Number(m[2]) === schoolId ? Number(m[3]) : 0; }));

export interface KetQuaLink { /** Tin n8n tự gửi. */ gui: number; /** Tin vào "Cần báo Zalo" để nhân viên gửi tay (hồ sơ ngoài phạm vi gửi tự động). */ tay: number; /** Trong khóa nhưng chưa chuyển "Đang học". */ cho: number; /** Chương trình học không có phần học online 120 giờ. */ khongCo: number }
/** Câu báo cho nhân viên sau khi lưu lớp hoặc hồ sơ (rỗng nếu không có gì để báo). */
export function cauLink(k: KetQuaLink): string {
  return [
    k.gui ? `Link học online sẽ gửi cho ${k.gui} học viên vào khoảng 8h05 sáng kế tiếp.` : '',
    k.tay ? `${k.tay} học viên không thuộc diện gửi tự động: tin link nằm ở mục "Cần báo Zalo" để nhân viên gửi.` : '',
    k.cho ? `${k.cho} học viên chưa chuyển "Đang học": link sẽ gửi sau khi chuyển.` : '',
    k.khongCo ? `${k.khongCo} học viên không có phần học online 120 giờ trong chương trình nên không gửi link.` : '',
  ].filter(Boolean).map((x) => ' ' + x).join('');
}
