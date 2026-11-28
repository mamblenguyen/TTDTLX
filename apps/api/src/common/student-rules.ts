/** Quy tắc thuần của hồ sơ học viên – port của inc/qldt/students.php và helpers.php (tong_da_dong). */
import { createHash } from 'crypto';
import { isDate } from './time';

export const STUDENT_STATUS_LIST = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX', 'Nghỉ', 'Lưu trữ'];

const MAP: Record<string, string[]> = {
  '': ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học'],   // tạo xong có thể vào học ngay
  'Mới tiếp nhận': ['Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học', 'Nghỉ', 'Lưu trữ'],
  'Chờ bổ sung': ['Mới tiếp nhận', 'Đã duyệt hồ sơ', 'Đang học', 'Nghỉ', 'Lưu trữ'],
  'Đã duyệt hồ sơ': ['Chờ bổ sung', 'Đang học', 'Nghỉ', 'Lưu trữ'],
  'Đang học': ['Chờ bổ sung', 'Bảo lưu', 'Chờ thi', 'Nghỉ', 'Lưu trữ'],
  'Bảo lưu': ['Chờ bổ sung', 'Đang học', 'Nghỉ', 'Lưu trữ'],
  'Chờ thi': ['Đang học', 'Bảo lưu', 'Đã thi đạt', 'Nghỉ', 'Lưu trữ'],
  'Đã thi đạt': ['Đã cấp GPLX', 'Lưu trữ'],
  'Đã cấp GPLX': ['Lưu trữ'],
  'Nghỉ': ['Mới tiếp nhận', 'Chờ bổ sung', 'Lưu trữ'],
  'Lưu trữ': ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã thi đạt', 'Đã cấp GPLX'],
};

/** Chuyển trạng thái có hợp lệ không (student_transition). */
export function studentTransition(from: string, to: string): boolean {
  if (!STUDENT_STATUS_LIST.includes(to)) return false;
  if (from === to) return true;
  return (MAP[from] ?? ['Chờ bổ sung', 'Lưu trữ']).includes(to);
}

export interface ChecklistInput { cccd?: string | null; dob?: string | null; phone?: string | null; address?: string | null; licenseClass?: string | null; foreign?: boolean; residenceNo?: string | null; hasPhoto?: boolean }
export const CHECKLIST_LABELS = ['CCCD / giấy tờ cư trú', 'Ngày sinh', 'Số điện thoại', 'Địa chỉ', 'Hạng đăng ký', 'Ảnh thẻ'] as const;

/** Danh sách điều kiện hồ sơ đủ để duyệt (student_checklist): nhãn → đạt/không. `today` theo giờ Việt Nam. */
export function studentChecklist(m: ChecklistInput, today: string): Record<(typeof CHECKLIST_LABELS)[number], boolean> {
  return {
    'CCCD / giấy tờ cư trú': m.foreign ? String(m.residenceNo ?? '').trim() !== '' : /^[0-9]{12}$/.test(String(m.cccd ?? '')),
    'Ngày sinh': isDate(m.dob) && (m.dob as string) < today,
    'Số điện thoại': !!m.phone,
    'Địa chỉ': !!m.address,
    'Hạng đăng ký': !!m.licenseClass,
    'Ảnh thẻ': !!m.hasPhoto,
  };
}
export const checklistComplete = (c: Record<string, boolean>) => !Object.values(c).includes(false);

/** Số tiền đã đóng (tong_da_dong): có số dư đầu kỳ thì cộng với phiếu thu; chưa có phiếu thì dùng số cũ. */
export function paidAmount(opening: number | string | null | undefined, paymentsSum: number, paymentsCount: number, legacy: number | string | null | undefined): number {
  if (opening !== null && opening !== undefined && opening !== '') return Number(opening) + paymentsSum;
  return paymentsCount ? paymentsSum : Number(legacy) || 0;
}

/** Dấu vân tay hồ sơ (student_fingerprint): form gửi kèm, lưu chỉ khi trùng → chống ghi đè khi hai người cùng sửa. */
export function studentFingerprint(name: string, fields: Record<string, unknown>): string {
  const keys = Object.keys(fields).sort();
  return createHash('sha256').update(JSON.stringify({ name, ...Object.fromEntries(keys.map((k) => [k, fields[k] ?? ''])) })).digest('hex');
}

/** Sự kiện thay đổi hồ sơ (student_event): chỉ ghi các trường lớp / hạng / trạng thái đã đổi. */
export function studentChanges(before: { classId?: number | null; licenseClass?: string | null; status?: string | null }, after: typeof before) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, label] of [['classId', 'Lớp'], ['licenseClass', 'Hạng'], ['status', 'Trạng thái']] as const) {
    const a = before[k] ?? '', b = after[k] ?? '';
    if (a !== b) out[label] = { from: a, to: b };
  }
  return out;
}
