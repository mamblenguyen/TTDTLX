'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }
const f = (form: FormData, k: string) => String(form.get(k) ?? '');

/** Lưu cài đặt thông báo (email, liên hệ, đẩy, Zalo, SMS, thanh toán). Các ô *_types nhiều lựa chọn gộp bằng dấu phẩy. */
export async function saveSettingsAction(_p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const body: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION')) body[k] = k.endsWith('_types') && body[k] ? `${body[k]},${v}` : v;
  const r = await api<{ message?: string }>('/notify-settings', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  revalidatePath('/admin/cai-dat');
  return { ok: 'Đã lưu cài đặt thông báo.' };
}

/** Lưu lịch gửi thông báo tự động. */
export async function saveScheduleAction(_p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const on = (k: string) => form.get(k) === '1';
  const body = {
    classReminder: { enabled: on('classReminder_enabled'), time: f(form, 'classReminder_time'), daysBefore: f(form, 'classReminder_daysBefore') },
    theoryApproval: { enabled: on('theoryApproval_enabled'), time: f(form, 'theoryApproval_time'), weekday: f(form, 'theoryApproval_weekday') },
    practiceReady: { enabled: on('practiceReady_enabled'), time: f(form, 'practiceReady_time') },
    debt: { enabled: on('debt_enabled'), time: f(form, 'debt_time'), weekday: f(form, 'debt_weekday') },
    installment: { enabled: on('installment_enabled'), time: f(form, 'installment_time'), marks: f(form, 'installment_marks') },
    expiry: { enabled: on('expiry_enabled'), time: f(form, 'expiry_time'), withinDays: f(form, 'expiry_withinDays') },
    progressAlert: { enabled: on('progressAlert_enabled'), time: f(form, 'progressAlert_time'), vangLienTiep: f(form, 'progressAlert_vangLienTiep'), choThucHanhDays: f(form, 'progressAlert_choThucHanhDays'), lauKhongHocDays: f(form, 'progressAlert_lauKhongHocDays'), treoGioDays: f(form, 'progressAlert_treoGioDays'), hetKhoaDays: f(form, 'progressAlert_hetKhoaDays'), lapLaiDays: f(form, 'progressAlert_lapLaiDays'), baoHocVien: on('progressAlert_baoHocVien'), baoNhanVien: on('progressAlert_baoNhanVien'), zaloNhanVien: f(form, 'progressAlert_zaloNhanVien'), zaloNhom: f(form, 'progressAlert_zaloNhom'), chiHoSo: f(form, 'progressAlert_chiHoSo') },
  };
  const r = await api<{ message?: string }>('/notify-schedule', { method: 'PUT', body });
  if (r.status >= 400) return { error: r.data?.message || 'Không lưu được lịch gửi.' };
  revalidatePath('/admin/cai-dat');
  return { ok: r.data.message || 'Đã lưu lịch gửi.' };
}

/** Gửi thử một thông báo để kiểm tra kênh. */
export async function sendTestAction(_p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const r = await api<{ message?: string }>('/notify-test', { body: { channel: f(form, 'channel'), to: f(form, 'to') } });
  if (r.status >= 400) return { error: r.data?.message || 'Không gửi thử được.' };
  revalidatePath('/admin/cai-dat');
  return { ok: r.data.message || 'Đã gửi thử.' };
}
