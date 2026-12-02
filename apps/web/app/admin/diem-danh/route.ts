import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { api, apiForm, getMe } from '@/lib/server-api';
import { FAIL_MSG } from '@/lib/biz';
import { adminUrl } from '@/lib/urls';

export const dynamic = 'force-dynamic';

/**
 * Nhận biểu mẫu điểm danh một buổi (gửi bằng fetch từ trang Điểm danh, hoặc gửi lại từ hàng đợi offline) rồi chuyển về trang buổi học.
 * Là route riêng (không phải server action) vì hàng đợi offline gửi lại bằng POST thường khi có mạng.
 */
export async function POST(req: Request) {
  if (!(await getMe())) return NextResponse.redirect(publicUrl(req, '/admin/dang-nhap'), 303);
  const form = await req.formData(), sid = String(form.get('session_id') ?? '');
  const back = (ok: boolean, msg: string) => NextResponse.redirect(publicUrl(req, adminUrl('lich-nghiep-vu', { session_id: sid, msg, type: ok ? 'success' : 'error' })), 303);
  if (form.get('is_dat') === '1') {   // buổi chạy DAT: gửi nguyên biểu mẫu (kèm ảnh) lên API
    const fd = new FormData();
    for (const [k, v] of form.entries()) {
      if (k === 'is_dat') continue;
      if (typeof v === 'string') fd.append(k, v); else if (v.size > 0) fd.append(k, v, v.name);
    }
    const r = await apiForm<{ message?: string }>('/attendance/save', fd);
    return r.status < 400 ? back(true, 'Đã lưu báo cáo chạy DAT.') : back(false, r.data?.message || 'Chưa lưu được. Hãy kiểm tra giờ, km và ảnh rồi thử lại.');
  }
  const body: Record<string, Record<string, string> | string> = { attendance: {}, hours: {}, kms: {}, ket_qua: {}, nhan_xet: {} };
  for (const [k, v] of form.entries()) {
    if (typeof v !== 'string') continue;
    const m = /^(attendance|hours|kms|ket_qua|nhan_xet)\[(\d+)\]$/.exec(k);
    if (m) (body[m[1]] as Record<string, string>)[m[2]] = v; else body[k] = v;
  }
  const r = await api<{ message?: string }>('/attendance/save', { body });
  return r.status < 400 ? back(true, 'Đã lưu nghiệp vụ.') : back(false, r.data?.message || FAIL_MSG);
}
