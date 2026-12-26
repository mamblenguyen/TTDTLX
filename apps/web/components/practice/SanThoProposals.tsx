import { Tag } from '@/components/ui/Badge';
import { HangFilter } from '@/components/ui/HangFilter';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ProposalEditor } from '@/components/practice/ProposalEditor';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { approveManyProposalsAction, approveProposalAction, dismissProposalAction } from '@/app/admin/(shell)/xep-thuc-hanh/actions';
import { BulkApprove, OweFilter } from '@/components/practice/ProposalBulk';

export interface SanThoProposal { category?: string; label?: string; countMax?: number; teachers?: { id: number; name: string }[]; studentId: number; name: string; license: string; fromDate: string; theoryEnd: string; warnings: string[]; items: { date: string; start: string; end: string; teacherName: string; plate: string; seats?: number }[]; owe?: boolean; needReplan?: boolean; rescheduledFrom?: string }

/** Lấy các đề xuất sân thô tự động đang chờ duyệt (rỗng nếu lỗi). */
export async function loadProposals(): Promise<SanThoProposal[]> {
  const r = await api<{ items: SanThoProposal[] }>('/practice/proposals');
  return r.status < 400 ? r.data.items : [];
}

const CATS = [
  { key: 'san_tho', title: 'Sân thô', intro: 'Học viên vừa xong lý thuyết' },
  { key: 'sa_hinh', title: 'Sa hình', intro: 'Học viên đã xong sân thô' },
  { key: 'duong_truong', title: 'Đường trường (DAT)', intro: 'Học viên đã xong sân thô' },
];

/** Mỗi phần thực hành (sân thô, sa hình, DAT) một khung "tự động chờ duyệt": hệ thống đã chọn sẵn giờ, thầy, xe; người sắp lịch duyệt một cú bấm. `back` = trang quay lại sau khi bấm. */
export function SanThoProposals({ proposals, back }: { proposals: SanThoProposal[]; back: string }) {
  if (!proposals.length) return null;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2"><HangFilter scope="#hang-proposals" /><OweFilter /></div>
      <div id="hang-proposals">
      {CATS.map((c) => {
        const list = proposals.filter((p) => (p.category ?? 'san_tho') === c.key);
        if (!list.length) return null;
        const lb = (c.title.split(' (')[0]).toLowerCase();
        return (
          <Card key={c.key} className="mb-5 border-brand/40" data-proposal-group={c.key}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h2 className="m-0 text-[17px] font-bold text-slate-800">{c.title} tự động chờ duyệt ({list.length}){list.some((p) => p.needReplan) ? <Tag tone="warn" className="ml-2 align-middle">{list.filter((p) => p.needReplan).length} cần chọn lại</Tag> : null}</h2>
              <BulkApprove category={c.key} label={lb} back={back} action={approveManyProposalsAction} /></div>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">{c.intro}: hệ thống đã chọn sẵn giờ, thầy, xe cho {lb}. Bấm <strong>Duyệt</strong> là lưu lịch và báo học viên, thầy một lượt. Chưa duyệt thì chưa báo ai.</p>
            <div className="grid gap-3">
              {list.map((p) => (
                <div key={p.studentId} data-hang={p.license || ''} data-owe={p.owe ? '1' : '0'} data-replan={p.needReplan ? '1' : '0'} className="rounded-xl border border-slate-200 p-3" data-proposal={p.studentId}>
                  <div><strong>{p.name}</strong> <Tag className="ml-1">Hạng {p.license}</Tag>{c.key === 'san_tho' ? <span className="text-[13px] text-slate-500"> xong lý thuyết {dmy(p.theoryEnd)}</span> : null}{p.owe ? <Tag tone="warn" className="ml-1">Còn nợ học phí</Tag> : null}{p.needReplan ? <Tag tone="bad" className="ml-1">Cần chọn lại</Tag> : p.rescheduledFrom ? <Tag tone="info" className="ml-1">Đã tự dời (đề xuất cũ từ {dmy(p.rescheduledFrom)})</Tag> : null}</div>
                  {p.warnings.map((w, i) => <p key={i} className="mb-0 mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[13px] text-amber-900">{w}</p>)}
                  <ul className="mb-0 mt-2 list-none p-0 text-sm">{p.items.map((it, i) => <li key={i} className="py-0.5">{wdOf(it.date)} {dmy(it.date)} · {it.start}–{it.end} · {it.teacherName} · Xe {it.plate}{it.seats && it.seats > 1 ? ` · ghép nhóm ${it.seats} học viên` : ''}</li>)}</ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <form action={approveProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><input type="hidden" name="category" value={c.key} /><input type="hidden" name="back" value={back} /><Button type="submit" disabled={!!p.needReplan || !p.items.length} title={p.needReplan ? 'Có buổi đã qua ngày: bấm Chỉnh đề xuất để chọn lại' : undefined}>Duyệt xếp {p.items.length} buổi</Button></form>
                    <ProposalEditor studentId={p.studentId} category={c.key} label={lb} name={p.name} fromDate={p.fromDate} count={Math.max(1, p.items.length)} countMax={Math.max(1, p.countMax ?? p.items.length)} teachers={p.teachers ?? []} />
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
