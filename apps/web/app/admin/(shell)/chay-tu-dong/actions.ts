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
export interface AutoBuoi { key: string; studentId: number; category: string; date: string; start: string; end: string; teacherId: number; vehicleId: number; joinSessionId?: number; group?: string; seats?: number; studentName: string; label: string; teacherName: string; plate: string }
export interface AutoXemTruoc { lyThuyet: { studentId: number; name: string; mode: string; label: string; first: string; last: string }[]; chuaChon: string[]; thucHanh: AutoBuoi[]; boQua: { name: string; reason: string }[]; thieu: { name: string; label: string; missing: number }[]; conLai: number; soNgay: number; ruoc: { name: string; meta: string; noDat: boolean }[] }
export type AutoResult = { ok: true; report: AutoReport } | { ok: false; message: string };

/** Chạy tự động toàn bộ: duyệt lý thuyết → xếp gói thực hành → ghép rước, trả báo cáo để hiện ngay trên trang. */
export async function runAutoAction(opts: AutoOptions, xem?: AutoXemTruoc): Promise<AutoResult> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<AutoReport>('/auto-run', { body: xem ? { ...opts, chot: { lyThuyet: xem.lyThuyet.map(({ studentId, mode }) => ({ studentId, mode })), thucHanh: xem.thucHanh.map(({ label: _l, teacherName: _t, plate: _p, ...i }) => i) } } : opts });
  return r.status < 400 ? { ok: true, report: r.data } : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}

/** Xem trước ai, ngày nào, thầy nào: không lưu gì và không báo ai. */
export async function previewAutoAction(opts: AutoOptions): Promise<{ ok: true; xem: AutoXemTruoc } | { ok: false; message: string }> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<AutoXemTruoc>('/auto-run/preview', { body: opts });
  return r.status < 400 ? { ok: true, xem: r.data } : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}
