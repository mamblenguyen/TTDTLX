'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const to = (args: Record<string, string | number | undefined>): never => redirect(adminUrl('cai-dat-san-tho', args));

/** Cấu hình sân thô (chỉ quản trị viên): số học viên tối đa mỗi buổi, thời lượng gợi ý, tự xếp sân thô cho mọi học viên. */
export async function sanThoConfigAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin') to({ msg: 'Chỉ quản trị viên được đổi cấu hình.', type: 'error' });
  const f = (k: string) => String(form.get(k) ?? '');
  const tuan = (k: string) => ({ bat: f(`${k}_bat`) === '1', soBuoi: Number(f(`${k}_soBuoi`)), ngayMoi: form.getAll(`${k}_ngayMoi`).map((x) => Number(x)), hienThi: f(`${k}_hienThi`), soNgay: Number(f(`${k}_soNgay`)), moiNgay1: f(`${k}_moiNgay1`) === '1', moiDauNgay: f(`${k}_moiDauNgay`) === '1' });
  const r = await api<{ message?: string }>('/practice/config', { method: 'PUT', body: { sanThoMax: Number(f('sanThoMax')), sanThoDuration: Number(f('sanThoDuration')), sanThoAuto: f('sanThoAuto') === '1', earlyDat: f('earlyDat') === '1', sanThoPropose: f('sanThoPropose') === '1', sanThoProposeDays: Number(f('sanThoProposeDays')), sanThoLinkAuto: f('sanThoLinkAuto') === '1', datMax: Number(f('datMax')), chuaCoLichLyThuyet: f('chuaCoLichLyThuyet') === 'mo' ? 'mo' : 'dong', datCanXongSanTho: f('datCanXongSanTho') === '1', sanThoCanDiemDanh: f('sanThoCanDiemDanh') === '1', tuanSanTho: tuan('tuanSanTho'), tuanDat: tuan('tuanDat'), tuanSaHinh: tuan('tuanSaHinh') } });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
