'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export interface AutoReport {
  ran: { theory: boolean; practice: boolean; pickup: boolean; days: number };
  theory: { approved: number; noChoice: { id: number; name: string }[]; failed: { name: string; message: string }[] };
  practice: { students: number; sessions: number; skipped: { name: string; reason: string }[]; shortfalls: { name: string; label: string; missing: number }[]; failed: { name: string; message: string }[]; zaloManual: number };
  pickup: { assigned: number; pending: number };
  check: { conflicts: string[] };
  todo: string[];
}
/** Cấu hình gửi lên khi chạy: các bước, số ngày, sân thô (theo cấu hình / mọi học viên / không), thầy, giờ và ngày bắt đầu chung. */
export interface AutoOptions { theory: boolean; practice: boolean; pickup: boolean; days: number; sanTho: 'config' | 'all' | 'none'; teacherId: number; startTime: string; fromDate: string }
export type AutoResult = { ok: true; report: AutoReport } | { ok: false; message: string };

/** Chạy tự động toàn bộ: duyệt lý thuyết → xếp gói thực hành → ghép rước, trả báo cáo để hiện ngay trên trang. */
export async function runAutoAction(opts: AutoOptions): Promise<AutoResult> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<AutoReport>('/auto-run', { body: opts });
  return r.status < 400 ? { ok: true, report: r.data } : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}
