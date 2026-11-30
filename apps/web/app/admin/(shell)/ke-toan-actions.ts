'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG, formBody } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Biểu mẫu → đường dẫn API, theo từng màn hình (chi phí xe, bảo dưỡng xe, báo cáo quản trị). */
const ROUTES: Record<string, Record<string, { path: string; ok: string; file?: boolean }>> = {
  'chi-phi-xe': {
    create: { path: '/ledger/create', file: true, ok: 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.' },
    reverse: { path: '/ledger/reverse', ok: 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.' },
    review: { path: '/ledger/review', ok: 'Đã lưu nghiệp vụ.' },
  },
  'bao-duong-xe': {
    maintenance_create: { path: '/ledger/maintenance', ok: 'Đã thêm lịch bảo dưỡng.' },
    maintenance_complete: { path: '/ledger/maintenance-complete', ok: 'Đã lưu nghiệp vụ.' },
  },
  'bao-cao-quan-tri': { revenue: { path: '/accounting/revenue', ok: 'Đã lưu nghiệp vụ.' } },
};

/** Gửi biểu mẫu nghiệp vụ của trang `page` (trường ẩn `_page`); thành công thì quay lại trang đó với thông báo. */
export async function ledgerAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const page = String(form.get('_page') ?? ''), act = String(form.get('business_action') ?? ''), route = ROUTES[page]?.[act];
  if (!route) return { error: 'Thao tác không thuộc màn hình này.' };
  if (page === 'chi-phi-xe' && act !== 'create' && String(form.get('kind') ?? '') !== 'vehicle') return { error: 'Thao tác không thuộc màn hình này.' };
  let r;
  if (route.file) {
    const fd = new FormData();
    for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && !['business_action', '_page'].includes(k) && !(v instanceof Blob && !v.size)) fd.append(k, v);
    r = await apiForm<{ message?: string }>(route.path, fd);
  } else r = await api<{ message?: string }>(route.path, { body: formBody(form, ['business_action', '_page']) });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl(page, { msg: route.ok, type: 'success' }));
}
