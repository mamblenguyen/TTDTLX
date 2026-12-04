'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';

export interface BusyData {
  teacher: { id: number; fullName: string }; from: string; to: string;
  sessions: { id: number; date: string; start: string; end: string; label: string }[];
  off: { dateFrom: string; dateTo: string; timeFrom: string; timeTo: string; weekdays: string; reason: string }[];
  available: { dateFrom: string; dateTo: string; timeFrom: string; timeTo: string; weekdays: string }[];
}
export type BusyResult = { ok: true; data: BusyData } | { ok: false; message: string };

async function office() {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') return null;
  return me;
}

/** Lịch bận của một thầy trong khoảng ngày (buổi đã xếp, lịch nghỉ, khung nhận dạy) cho cửa sổ chọn ngày. */
export async function teacherBusyAction(teacherId: number, from: string, to: string): Promise<BusyResult> {
  if (!(await office())) return { ok: false, message: 'Bạn không có quyền.' };
  const q = new URLSearchParams({ teacherId: String(teacherId), from, to });
  const r = await api<BusyData>(`/practice/teacher-busy?${q}`);
  return r.status < 400 ? { ok: true, data: r.data } : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}

/** Kiểm tra thử một buổi đổi sang ngày khác: trùng thầy, xe, học viên, ngoài khung dạy, thầy nghỉ… */
export async function checkSlotAction(p: { studentIds: number[]; teacherId: number; vehicleId: number; category: string; date: string; start: string; end: string }): Promise<{ ok: boolean; message: string }> {
  if (!(await office())) return { ok: false, message: 'Bạn không có quyền.' };
  const r = await api<{ ok: boolean; message: string }>('/practice/check-slot', { body: p });
  return r.status < 400 ? r.data : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}

export interface ReplanItem { date: string; start: string; end: string; teacherName: string; plate: string; seats?: number }
export type ReplanResult = { ok: true; items: ReplanItem[]; message: string; saved: boolean } | { ok: false; message: string };
/** Chỉnh đề xuất sân thô: chọn thầy, ngày bắt đầu, số buổi. `save` = false chỉ xem thử, true = lưu lại đề xuất. */
export async function replanProposalAction(studentId: number, p: { category: string; teacherId: number; fromDate: string; count: number; save: boolean }): Promise<ReplanResult> {
  if (!(await office())) return { ok: false, message: 'Bạn không có quyền.' };
  const r = await api<{ items: ReplanItem[]; message: string; saved: boolean }>(`/practice/proposals/${studentId}/replan`, { body: p });
  return r.status < 400 ? { ok: true, ...r.data } : { ok: false, message: (r.data as any)?.message || FAIL_MSG };
}
