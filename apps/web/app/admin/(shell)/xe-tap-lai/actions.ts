'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

/** Thêm (id = 0) hoặc sửa xe tập lái. */
export async function saveVehicleAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const f = (k: string) => String(form.get(k) ?? '');
  const plate = f('bien_so').replace(/<[^>]*>/g, '').trim().toUpperCase();
  if (!plate) return { error: 'Vui lòng nhập biển số.' };
  const body = { plateNumber: plate, name: f('ten_goi').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(), vehicleType: f('loai_xe'), licenseClass: f('hang_xe'), branchId: f('chi_nhanh'), inspectionExpiry: f('han_kiem_dinh') || null, insuranceExpiry: f('han_bao_hiem') || null, permitExpiry: f('han_giay_phep') || null, note: f('ghi_chu'), trainingOff: !form.get('dung_lich_hoc') };
  const r = id ? await api<{ message?: string }>(`/vehicles/${id}`, { method: 'PATCH', body }) : await api<{ message?: string }>('/vehicles', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('xe-tap-lai', { msg: 'Đã lưu xe tập lái.', type: 'success' }));
}

/** Bật / tắt xe khỏi lịch học (xe có thời gian dùng riêng). */
export async function toggleVehicleAction(form: FormData): Promise<void> {
  await authed();
  const off = form.get('off') === '1';
  const r = await api<{ message?: string }>(`/vehicles/${Number(form.get('id'))}`, { method: 'PATCH', body: { trainingOff: off } });
  redirect(adminUrl('xe-tap-lai', r.status < 400 ? { msg: off ? 'Đã tắt xe khỏi lịch học (dùng riêng).' : 'Đã bật xe cho lịch học.', type: 'success' } : { msg: r.data?.message || 'Không đổi được trạng thái xe.', type: 'error' }));
}

export async function deleteVehicleAction(form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string }>(`/vehicles/${Number(form.get('id'))}`, { method: 'DELETE' });
  redirect(adminUrl('xe-tap-lai', r.status < 400 ? { msg: 'Đã xoá xe tập lái.', type: 'success' } : { msg: r.data?.message || 'Không thể xoá xe.', type: 'error' }));
}
