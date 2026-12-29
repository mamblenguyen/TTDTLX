'use client';

import { useFormStatus } from 'react-dom';
import { theoryApprovalAction } from '@/app/admin/(shell)/duyet-ly-thuyet/actions';
import { Button } from '@/components/ui/Button';
import { dmy } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import { confirmClick } from '@/components/ui/dialog';
import { HangFilter } from '@/components/ui/HangFilter';

export interface PendingStudent { id: number; name: string; code: string; license: string; phone?: string; zalo?: string; registered?: string; branch?: string; choice?: string; by?: string }
function Btn({ value, children, primary, confirm }: { value: string; children: string; primary?: boolean; confirm?: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" name="do" value={value} variant={primary ? 'primary' : 'secondary'} disabled={pending} onClick={confirmClick(confirm)}>{children}</Button>;
}
const select = 'min-h-[38px] w-full min-w-[180px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Bảng chốt hình thức học lý thuyết (online / trực tiếp) cho học viên chờ xếp lịch; duyệt xếp lịch hoặc chỉ lưu lựa chọn. */
export function TheoryApprovalForm({ items, multiBranch, offLabel, onLabel }: { items: PendingStudent[]; multiBranch: boolean; offLabel: string; onLabel: string }) {
  return (
    <form action={theoryApprovalAction}>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Học viên chờ xếp lịch lý thuyết ({items.length})</h2>
      <HangFilter scope="#hang-theory-approval" className="mb-3" />
      <div id="hang-theory-approval" className="mb-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="rtable w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Học viên</th><th className="px-3 py-2.5">Hạng</th><th className="px-3 py-2.5">Điện thoại</th><th className="px-3 py-2.5">Tiếp nhận</th>{multiBranch ? <th className="px-3 py-2.5">Chi nhánh</th> : null}<th className="px-3 py-2.5">Hình thức học</th><th className="px-3 py-2.5">Buổi đầu (nếu đã học)</th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} data-hang={s.license || ''} className="border-t border-slate-100">
                <td className="px-3 py-2.5"><input type="hidden" name={`name_${s.id}`} value={s.name} /><a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id: s.id })}>{s.name}</a><small className="block text-slate-500">{s.code}</small></td>
                <td className="px-3 py-2.5">{s.license}</td>
                <td className="px-3 py-2.5">{s.phone || '—'}{s.zalo ? <><br /><a className="text-xs font-semibold text-brand hover:underline" target="_blank" rel="noopener noreferrer" href={s.zalo}>Nhắn Zalo</a></> : null}</td>
                <td className="px-3 py-2.5">{s.registered ? dmy(s.registered) : '—'}</td>{multiBranch ? <td className="px-3 py-2.5">{s.branch || '—'}</td> : null}
                <td className="px-3 py-2.5"><select name={`mode_${s.id}`} defaultValue={s.choice ?? ''} aria-label={`Hình thức học của ${s.name}`} className={select}><option value="">— Chưa chọn —</option><option value="offline">{offLabel}</option><option value="online">{onLabel}</option></select>{s.choice ? <small className="block text-slate-500">{s.by === 'student' ? 'Học viên tự chọn' : 'Nhân viên ghi nhận'}</small> : null}</td>
                <td className="px-3 py-2.5"><input type="date" name={`batdau_${s.id}`} aria-label={`Ngày buổi đầu của ${s.name}`} className={select} /><small className="block text-slate-500">Để trống = xếp từ tuần tới. Chọn ngày buổi đã học (đúng thứ của lịch) để xếp đủ buổi từ ngày đó.</small></td>
              </tr>
            ))}
            {!items.length ? <tr><td colSpan={multiBranch ? 7 : 6} className="p-6 text-center text-slate-500">Không có học viên nào đang chờ xếp lịch lý thuyết.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {items.length ? (
        <>
          <div className="flex flex-wrap gap-2"><Btn value="approve" primary confirm="Xếp lịch và báo cho tất cả học viên đã có hình thức học?">Duyệt & xếp lịch cho học viên đã có hình thức học</Btn><Btn value="save">Chỉ lưu lựa chọn (chưa xếp lịch)</Btn></div>
          <p className="mt-3 text-[13px] text-slate-500">Học viên đã có hình thức học thì được duyệt luôn khi bấm nút trên; học viên để “Chưa chọn” sẽ ở lại chờ.</p>
        </>
      ) : null}
    </form>
  );
}
