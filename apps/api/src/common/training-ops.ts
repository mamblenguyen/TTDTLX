/** Điều chỉnh đào tạo (business-enrollment.php: training_propose / training_review) – các quy tắc thuần. */
import { createHash } from 'crypto';

export const OP_KINDS = ['transfer', 'reserve', 'resume', 'withdraw', 'fee', 'refund', 'license_handover'] as const;
export type OpKind = (typeof OP_KINDS)[number];
export const REFUND_METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'];
export const KIND_LABELS: Record<string, string> = { transfer: 'Chuyển lớp cùng hạng', reserve: 'Bảo lưu', resume: 'Học lại sau bảo lưu', withdraw: 'Nghỉ / chấm dứt', fee: 'Điều chỉnh học phí / lịch đóng', refund: 'Ghi nhận hoàn tiền thực tế', license_handover: 'Bàn giao GPLX' };
export const BRIEF_LABELS: [string, string][] = [['class_id', 'Lớp'], ['tuition', 'Học phí'], ['amount', 'Số tiền'], ['date', 'Ngày'], ['addendum_no', 'Số phụ lục'], ['reference', 'Mã đối soát'], ['recipient', 'Người nhận']];

/** Dấu vân tay hồ sơ lúc lập đề nghị: lớp, hạng, học phí, lịch đóng, trạng thái (student_fingerprint). */
export function opFingerprint(s: { classId: number | null; licenseClass: string | null; tuitionTotal: unknown; feeSchedule: unknown; status: string }): string {
  return createHash('sha256').update(JSON.stringify([s.classId ?? 0, s.licenseClass ?? '', Number(s.tuitionTotal) || 0, s.feeSchedule ?? [], s.status])).digest('hex');
}

/** biz_schedule_input: "YYYY-MM-DD=số tiền" mỗi dòng → hai mảng. */
export function parseScheduleLines(raw: unknown): { ok: true; dates: string[]; amounts: string[] } | { ok: false; error: string } {
  const dates: string[] = [], amounts: string[] = [];
  for (const line of String(raw ?? '').split(/\r\n|\r|\n/)) {
    const l = line.trim(); if (!l) continue;
    const m = /^(\d{4}-\d{2}-\d{2})\s*=\s*([0-9]+(?:\.[0-9]{1,2})?)$/.exec(l);
    if (!m) return { ok: false, error: 'Mỗi đợt nhập theo dạng YYYY-MM-DD=số tiền.' };
    dates.push(m[1]); amounts.push(m[2]);
  }
  return { ok: true, dates, amounts };
}

export interface ApplyCtx { kind: string; state: string; checklistOk: boolean; recognized: number; newTuition: number; refund: number; paid: number; hasGplx: boolean; handedOver: boolean }
/** Kiểm tra theo loại khi duyệt (switch trong biz_training_review); trả về câu lỗi hoặc null. */
export function applyBlockers(c: ApplyCtx): string | null {
  switch (c.kind) {
    case 'transfer': return ['Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi'].includes(c.state) ? null : 'Trạng thái không cho phép chuyển lớp.';
    case 'reserve': return ['Đang học', 'Chờ thi'].includes(c.state) ? null : 'Chỉ bảo lưu hồ sơ đang học/chờ thi.';
    case 'resume': return c.state !== 'Bảo lưu' ? 'Hồ sơ không ở trạng thái bảo lưu.' : !c.checklistOk ? 'Hồ sơ còn thiếu/hết hạn.' : null;
    case 'withdraw': return ['Đã cấp GPLX', 'Lưu trữ', 'Nghỉ'].includes(c.state) ? 'Hồ sơ đã hoàn tất/ngừng.' : null;
    case 'fee': return c.recognized <= c.newTuition ? null : 'Cần điều chỉnh doanh thu đã ghi nhận trước khi giảm giá trị hồ sơ.';
    case 'refund': return c.refund <= c.paid ? null : 'Số hoàn vượt số tiền đã thu ròng hiện tại.';
    case 'license_handover': return c.state !== 'Đã cấp GPLX' || !c.hasGplx ? 'Chưa có GPLX được ghi nhận.' : c.handedOver ? 'GPLX đã được ghi nhận bàn giao.' : null;
    default: return 'Loại đề nghị không hợp lệ.';
  }
}
