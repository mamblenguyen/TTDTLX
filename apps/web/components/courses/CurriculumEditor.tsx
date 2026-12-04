'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { saveCurriculumAction } from '@/app/admin/(shell)/noi-dung-website/actions';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirmClick } from '@/components/ui/dialog';

export interface CurRow { id?: number | string; ten: string; loai: string; so_luong?: number | string; toi_da?: number | string; don_vi: string; gio_kem?: number | string; ap_dung_tu?: string[]; bat_buoc?: boolean; ghi_chu?: string }
const TYPES: [string, string][] = [['ly_thuyet', 'Lý thuyết tại lớp'], ['ly_thuyet_online', 'Lý thuyết online (tự học)'], ['san_tho', 'Thực hành sân thô (tự chọn)'], ['sa_hinh', 'Thực hành sa hình'], ['duong_truong', 'Thực hành đường trường (DAT)'], ['ban_dem', 'Chạy ban đêm'], ['xe_tu_dong', 'Xe số tự động'], ['xe_tai', 'Chạy xe tải'], ['cam_ung', 'Cảm ứng sa hình'], ['cam_ung_duong_truong', 'Cảm ứng đường trường'], ['thi_thu', 'Thực hành thi thử'], ['thi', 'Ngày thi'], ['khac', 'Khác']];
const UNITS: [string, string][] = [['buoi', 'buổi'], ['gio', 'giờ'], ['km', 'km'], ['ngay', 'ngày']];
const input = 'min-h-[36px] w-full min-w-[70px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const blank = (): CurRow => ({ id: '', ten: '', loai: 'ly_thuyet', so_luong: '', toi_da: '', don_vi: 'buoi', gio_kem: '', ap_dung_tu: [], bat_buoc: true, ghi_chu: '' });
function Save({ children, name, value, variant }: { children: string; name: string; value: string; variant?: 'primary' | 'secondary' }) { const { pending } = useFormStatus(); return <Button type="submit" name={name} value={value} variant={variant} disabled={pending}>{children}</Button>; }

/** Nội dung học của khóa: bảng các mục (bắt buộc, loại, số lượng, đơn vị, hạng áp dụng…), thêm/bỏ dòng, nạp mẫu theo hạng. */
export function CurriculumEditor({ courseId, title, license, initial }: { courseId: number; title: string; license?: string; initial: CurRow[] }) {
  const [rows, setRows] = useState<(CurRow & { _k: number })[]>(() => initial.map((r, i) => ({ ...r, _k: i }))), [next, setNext] = useState(initial.length);
  return (
    <Card>
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Nội dung học</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Danh sách các mục học viên phải học trong khóa <strong>{title}</strong> (hạng {license || '—'}). Tick <strong>Bắt buộc</strong> cho mục buộc phải học đủ. Khi xếp lịch, ô “Nội dung” gợi ý đúng tên các mục này; tiến độ từng học viên được đối chiếu từ các buổi đã điểm danh có mặt.</p>
      <form action={saveCurriculumAction.bind(null, courseId)}>
        <div className="mb-3 overflow-x-auto rounded-xl border border-slate-200">
          <table className="rtable w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>{['Bắt buộc', 'Tên nội dung', 'Loại', 'Số lượng', 'Tối đa', 'Đơn vị', 'Kèm số giờ', 'Áp dụng khi có GPLX hạng', 'Ghi chú', ''].map((h, i) => <th key={i} className="px-2 py-2.5">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const f = `nd[${i}]`;
                return (
                  <tr key={r._k} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 text-center"><input type="hidden" name={`${f}[id]`} value={r.id ?? ''} /><input type="checkbox" name={`${f}[bat_buoc]`} value="1" defaultChecked={!!r.bat_buoc} aria-label="Bắt buộc" className="size-4 accent-brand" /></td>
                    <td className="px-2 py-1.5"><input name={`${f}[ten]`} required defaultValue={r.ten} placeholder="VD: Thực hành sa hình" className={`${input} min-w-[200px]`} /></td>
                    <td className="px-2 py-1.5"><select name={`${f}[loai]`} defaultValue={r.loai} className={input}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                    <td className="px-2 py-1.5"><input type="number" min={0} step={0.5} name={`${f}[so_luong]`} defaultValue={r.so_luong ?? ''} className={input} /></td>
                    <td className="px-2 py-1.5"><input type="number" min={0} step={0.5} name={`${f}[toi_da]`} defaultValue={r.toi_da || ''} placeholder="—" className={input} /></td>
                    <td className="px-2 py-1.5"><select name={`${f}[don_vi]`} defaultValue={r.don_vi} className={input}>{UNITS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                    <td className="px-2 py-1.5"><input type="number" min={0} step={0.5} name={`${f}[gio_kem]`} defaultValue={r.gio_kem || ''} placeholder="—" className={input} /></td>
                    <td className="px-2 py-1.5"><input name={`${f}[ap_dung_tu]`} defaultValue={(r.ap_dung_tu ?? []).join(',')} placeholder="Tất cả" className={input} /></td>
                    <td className="px-2 py-1.5"><input name={`${f}[ghi_chu]`} defaultValue={r.ghi_chu ?? ''} className={input} /></td>
                    <td className="px-2 py-1.5"><Button size="sm" variant="danger" onClick={() => setRows((rs) => rs.filter((x) => x._k !== r._k))}>Xóa</Button></td>
                  </tr>
                );
              })}
              {!rows.length ? <tr><td colSpan={10} className="p-5 text-center text-slate-500">Chưa có nội dung học. Bấm “Nạp mẫu theo hạng” để tạo nhanh theo quy định của trung tâm, hoặc “+ Thêm nội dung”.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="mb-3 mt-0 text-[13px] text-slate-500"><b>Số lượng / Tối đa</b>: VD sa hình 4–6 buổi. <b>Kèm số giờ</b>: tổng giờ yêu cầu cho mục tính bằng km (VD DAT 810 km · 20 giờ). <b>Áp dụng khi có GPLX hạng</b>: để trống = mọi học viên; VD “B” = chỉ học viên nâng từ hạng B.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => { setRows((rs) => [...rs, { ...blank(), _k: next }]); setNext(next + 1); }}>+ Thêm nội dung</Button>
          <Save name="save" value="1">Lưu nội dung học</Save>
          <Button type="submit" variant="secondary" name="load_preset" value="1" onClick={confirmClick(rows.length ? 'Thay toàn bộ nội dung hiện tại bằng mẫu theo hạng?' : undefined)}>Nạp mẫu theo hạng</Button>
        </div>
      </form>
    </Card>
  );
}
