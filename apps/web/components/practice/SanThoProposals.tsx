import { Tag } from '@/components/ui/Badge';
import { HangFilter } from '@/components/ui/HangFilter';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ProposalEditor } from '@/components/practice/ProposalEditor';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { approveProposalAction, dismissProposalAction } from '@/app/admin/(shell)/xep-thuc-hanh/actions';

export interface SanThoProposal { category?: string; label?: string; countMax?: number; teachers?: { id: number; name: string }[]; studentId: number; name: string; license: string; fromDate: string; theoryEnd: string; warnings: string[]; items: { date: string; start: string; end: string; teacherName: string; plate: string; seats?: number }[] }

/** Lấy các đề xuất sân thô tự động đang chờ duyệt (rỗng nếu lỗi). */
export async function loadProposals(): Promise<SanThoProposal[]> {
  const r = await api<{ items: SanThoProposal[] }>('/practice/proposals');
  return r.status < 400 ? r.data.items : [];
}

const CATS = [
  { key: 'san_tho', title: 'Sân thô', intro: 'Học viên vừa xong lý thuyết' },
  { key: 'sa_hinh', title: 'Sa hình', intro: 'Học viên đã xong sân thô' },
  { key: 'duong_truong', title: 'Đường trường (DAT)', intro: 'Học viên đã xong sa hình' },
];

/** Mỗi phần thực hành (sân thô, sa hình, DAT) một khung "tự động chờ duyệt": hệ thống đã chọn sẵn giờ, thầy, xe; người sắp lịch duyệt một cú bấm. `back` = trang quay lại sau khi bấm. */
export function SanThoProposals({ proposals, back }: { proposals: SanThoProposal[]; back: string }) {
  if (!proposals.length) return null;
  return (
    <>
      <HangFilter scope="#hang-proposals" className="mb-3" />
      <div id="hang-proposals">
      {CATS.map((c) => {
        const list = proposals.filter((p) => (p.category ?? 'san_tho') === c.key);
        if (!list.length) return null;
        const lb = (c.title.split(' (')[0]).toLowerCase();
        return (
          <Card key={c.key} className="mb-5 border-brand/40" data-proposal-group={c.key}>
            <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">{c.title} tự động chờ duyệt ({list.length})</h2>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">{c.intro}: hệ thống đã chọn sẵn giờ, thầy, xe cho {lb}. Bấm <strong>Duyệt</strong> là lưu lịch và báo học viên, thầy một lượt. Chưa duyệt thì chưa báo ai.</p>
            <div className="grid gap-3">
              {list.map((p) => (
                <div key={p.studentId} data-hang={p.license || ''} className="rounded-xl border border-slate-200 p-3" data-proposal={p.studentId}>
                  <div><strong>{p.name}</strong> <Tag className="ml-1">Hạng {p.license}</Tag>{c.key === 'san_tho' ? <span className="text-[13px] text-slate-500"> xong lý thuyết {dmy(p.theoryEnd)}</span> : null}</div>
                  {p.warnings.map((w, i) => <p key={i} className="mb-0 mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[13px] text-amber-900">{w}</p>)}
                  <ul className="mb-0 mt-2 list-none p-0 text-sm">{p.items.map((it, i) => <li key={i} className="py-0.5">{wdOf(it.date)} {dmy(it.date)} · {it.start}–{it.end} · {it.teacherName} · Xe {it.plate}{it.seats && it.seats > 1 ? ` · ghép nhóm ${it.seats} học viên` : ''}</li>)}</ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <form action={approveProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><input type="hidden" name="category" value={c.key} /><input type="hidden" name="back" value={back} /><Button type="submit">Duyệt xếp {p.items.length} buổi</Button></form>
                    <ProposalEditor studentId={p.studentId} category={c.key} label={lb} name={p.name} fromDate={p.fromDate} count={p.items.length} countMax={p.countMax ?? p.items.length} teachers={p.teachers ?? []} />
                    <form action={dismissProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><input type="hidden" name="category" value={c.key} /><input type="hidden" name="back" value={back} /><Button type="submit" variant="secondary">Bỏ qua</Button></form>
                    <form action={dismissProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><input type="hidden" name="category" value={c.key} /><input type="hidden" name="back" value={back} /><input type="hidden" name="off" value="1" /><Button type="submit" variant="secondary">Không đề xuất nữa</Button></form>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
      </div>
    </>
  );
}
