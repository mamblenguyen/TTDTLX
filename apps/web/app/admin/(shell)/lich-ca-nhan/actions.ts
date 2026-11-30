'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import type { CalEvent } from '@/lib/calendar';

export type CalResult = { ok: true; data: any } | { ok: false; message: string; suggest?: { date?: string; slots?: { start: string; end: string }[]; teachers?: { id: number; name: string }[] } };

/** Mọi thao tác ghi lịch: save / move / delete / adjust / free_teachers (cùng API ghi lịch của bản cũ). */
export async function calendarWriteAction(action: string, data: Record<string, string>, token: string): Promise<CalResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<any>('/calendar/write', { body: { ...data, calendar_action: action, operation_token: token } });
  if (r.status >= 400) return { ok: false, message: r.data?.message || 'Không thể lưu lịch.', suggest: r.data?.suggest };
  return { ok: true, data: r.data as { event?: CalEvent; id?: number; operation_token?: string; teachers?: unknown; repeat?: { created: number; skipped: string[] } } };
}

/** Tab "Học viên" của buổi lý thuyết chung. */
export async function theoryRosterAction(op: 'roster' | 'candidates' | 'add' | 'confirm' | 'staff_confirm' | 'remove', id: number, p: { studentId?: number; q?: string; only?: boolean; on?: boolean } = {}): Promise<CalResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const sid = p.studentId ?? 0;
  const r = op === 'roster' ? await api<any>(`/theory/sessions/${id}`)
    : op === 'candidates' ? await api<any>(`/theory/sessions/${id}/candidates?q=${encodeURIComponent(p.q ?? '')}`)
    : op === 'add' ? await api<any>(`/theory/sessions/${id}/students`, { body: { studentId: sid, onlyThis: !!p.only } })
    : op === 'confirm' ? await api<any>(`/theory/sessions/${id}/confirm`, { body: {} })
    : op === 'staff_confirm' ? await api<any>(`/theory/sessions/${id}/students/${sid}/confirm`, { body: { on: !!p.on } })
    : await api<any>(`/theory/sessions/${id}/students/${sid}`, { method: 'DELETE' });
  return r.status < 400 ? { ok: true, data: r.data } : { ok: false, message: r.data?.message || 'Không thực hiện được.' };
}

/** Học viên tự đặt / đổi / rút giờ thực hành (self-book). */
export async function selfBookAction(op: 'slots' | 'move_slots' | 'book' | 'move' | 'withdraw', p: { date?: string; duration?: string | number; cat?: string; source?: number; slot?: string; reason?: string; id?: number }): Promise<CalResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = op === 'slots' ? await api<any>(`/booking/slots?${new URLSearchParams({ date: p.date ?? '', duration: String(p.duration ?? ''), hang_muc: p.cat ?? '' })}`)
    : op === 'move_slots' ? await api<any>(`/booking/slots?${new URLSearchParams({ date: p.date ?? '', source: String(p.source ?? '') })}`)
    : op === 'book' ? await api<any>('/booking/book', { body: { hangMuc: p.cat, slot: p.slot, reason: p.reason } })
    : op === 'move' ? await api<any>('/booking/move', { body: { sourceSessionId: Number(p.source), slot: p.slot, reason: p.reason } })
    : await api<any>(`/booking/${Number(p.id) || 0}/withdraw`, { body: {} });
  return r.status < 400 ? { ok: true, data: r.data } : { ok: false, message: r.data?.message || 'Không thực hiện được.' };
}
