import type { FormState } from '@/types/auth';

export type FieldType = 'text' | 'number' | 'money' | 'date' | 'time' | 'select' | 'textarea' | 'checkbox' | 'csv' | 'file';
/** Cặp [giá trị, nhãn] để giữ đúng thứ tự hiển thị. */
export type Options = [string, string][];
export interface FieldSpec { label: string; type?: FieldType; required?: boolean; options?: Options; value?: unknown }
export type Fields = Record<string, FieldSpec>;

/** Danh sách { id, name } → ô chọn, có dòng "— Chọn —" đầu. */
export const opts = (rows: { id: number; name: string }[], first = '— Chọn —'): Options => [['', first], ...rows.map((r): [string, string] => [String(r.id), r.name])];

/** Nhãn tiếng Việt cho trạng thái nghiệp vụ (bản gốc: biz_label). */
export const BIZ_LABELS: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', applied: 'Đã áp dụng', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện', cancelled: 'Đã hủy', posted: 'Đã ghi nhận', planned: 'Đã lên lịch', completed: 'Hoàn tất' };
export const bizLabel = (v: unknown): string => BIZ_LABELS[String(v)] ?? String(v ?? '');

/** Gom FormData của biểu mẫu nghiệp vụ thành body JSON (bỏ các trường nội bộ của Next). */
export function formBody(form: FormData, drop: string[] = ['business_action']): Record<string, string> {
  const body: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION') && !drop.includes(k)) body[k] = v;
  return body;
}
export const FAIL_MSG = 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
export type BizAction = (prev: FormState, form: FormData) => Promise<FormState>;
