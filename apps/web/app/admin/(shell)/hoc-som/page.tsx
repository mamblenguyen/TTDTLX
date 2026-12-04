import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { dmy } from '@/lib/format';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { earlyManyAction } from './actions';
import { HangFilter } from '@/components/ui/HangFilter';

export const metadata: Metadata = { title: 'Cho học sớm' };

interface Row { id: number; name: string; code: string; license: string; owner: string; theoryEnd: string; early: boolean; upcoming: number }

/** Cho học thực hành sớm: học viên còn đang học lý thuyết (6 tuần) mà muốn học sân thô và sa hình trước; chỉ người sắp lịch bật được. */
export default async function EarlyPracticePage() {
  const { me, shell } = await requirePage('hoc-som');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<{ items: Row[] }>('/practice/theory-students');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const items = r.data.items ?? [];
  return (
    <>
      <PageHeader me={me} slug="hoc-som" title="Cho học sớm" pending={shell.pending} />
      <Card>
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học viên đang học lý thuyết ({items.length})</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Học viên nào muốn học thực hành sớm thì bật <strong>Cho học sớm</strong>: trong lúc còn học lý thuyết họ được xếp <strong>sân thô và sa hình</strong> (DAT đợi xong lý thuyết). Học viên được bật sẽ hiện ở tab <strong>Chờ xếp sân thô</strong> và <strong>Chờ xếp thực hành</strong>, và buổi thực hành không bao giờ trùng giờ học lý thuyết. Tích nhiều người rồi bật một lần cho nhanh.</p>
        {!items.length ? <p className="m-0 text-sm text-slate-500">Chưa có học viên nào đang học lý thuyết (cần duyệt lịch lý thuyết trước).</p> : (
          <form action={earlyManyAction}>
            <div className="mb-3 flex flex-wrap gap-2.5">
              <button type="submit" name="on" value="1" className="min-h-[38px] rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:opacity-90">Cho học sớm các học viên đã chọn</button>
              <Button type="submit" variant="secondary" name="on" value="0">Tắt học sớm các học viên đã chọn</Button>
            </div>
            <HangFilter scope="#hang-hoc-som" className="mb-3" />
            <div id="hang-hoc-som" className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="rtable w-full md:min-w-[640px] border-collapse text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-2.5">Chọn</th><th className="p-2.5">Học viên</th><th className="p-2.5">Phụ trách</th><th className="p-2.5">Lý thuyết kết thúc</th><th className="p-2.5">Đã xếp sắp tới</th><th className="p-2.5">Trạng thái</th></tr></thead>
                <tbody>{items.map((s) => (
                  <tr key={s.id} data-hang={s.license || ''} className="border-t border-slate-100">
                    <td className="p-2.5"><input type="checkbox" name="ids" value={s.id} aria-label={`Chọn ${s.name}`} className="size-4 accent-brand" /></td>
                    <td className="p-2.5"><strong>{s.name}</strong><br /><span className="text-xs text-slate-500">{[s.code, `Hạng ${s.license}`].filter(Boolean).join(' · ')}</span></td>
                    <td className="p-2.5">{s.owner || '—'}</td><td className="p-2.5">{s.theoryEnd ? dmy(s.theoryEnd) : '—'}</td><td className="p-2.5">{s.upcoming ? `${s.upcoming} buổi` : '—'}</td>
                    <td className="p-2.5">{s.early ? <Tag tone="ok">Được học sớm</Tag> : <Tag>Chờ xong lý thuyết</Tag>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
