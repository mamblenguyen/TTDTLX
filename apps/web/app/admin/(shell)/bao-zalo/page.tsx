import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { GuiNhanhHook } from '@/components/zalo/GuiNhanhHook';
import { BoQuaTruoc } from '@/components/zalo/BoQuaTruoc';
import { ZaloTask, UnlinkedContacts, type Unlinked, type ZaloItem } from '@/components/zalo/ZaloTask';
import { Alert } from '@/components/ui/Alert';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { zaloDoneAllAction } from './actions';
import { cn } from '@/components/ui/cn';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Báo khách qua Zalo' };

const STATUS: [string, string][] = [['pending', 'Đang chờ'], ['done', 'Đã báo'], ['skipped', 'Đã bỏ qua']];
const LOAI: [string, string][] = [['lich_moi', 'Lịch học mới'], ['doi_lich', 'Đổi lịch'], ['huy_lich', 'Hủy lịch'], ['nhac_buoi', 'Nhắc buổi học'], ['hoc_phi', 'Học phí'], ['tien_do', 'Tiến độ học'], ['khac', 'Thông báo khác']];
const chip = 'rounded-full border px-3.5 py-1.5 text-[13px] font-semibold';
const on = (a: boolean) => (a ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand');
type Counts = { total: number; can_gui_tay: number; cho_n8n: number; het_han?: number; qua_han: number; sap_hoc: number; loai: Record<string, number> };
type ListRes = { items: ZaloItem[]; counts: Counts; owners: { id: number; name: string }[]; guiNhanh: boolean; summary: { pending: number; doneToday: number; skippedToday: number; overdue: number } };
const KEYS = ['status', 'mine', 'loai', 'tu_dong', 'qua_han', 'sap_hoc', 'owner', 'tim'] as const;

/** Báo khách qua Zalo: hàng đợi tin phải báo cho học viên qua Zalo (n8n tự gửi hoặc nhân viên gửi tay), có bộ lọc, mục đích từng tin và nút gửi ngay. */
export default async function ZaloPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('bao-zalo');
  if (me.role === 'giao_vien') redirect('/admin');
  const status = ['pending', 'done', 'skipped'].includes(searchParams.status ?? '') ? searchParams.status! : 'pending', mine = searchParams.mine === '1';
  const f: Record<string, string | undefined> = { status, mine: mine ? '1' : undefined, loai: LOAI.some(([k]) => k === searchParams.loai) ? searchParams.loai : undefined, tu_dong: ['can_gui_tay', 'cho_n8n', 'het_han'].includes(searchParams.tu_dong ?? '') && status === 'pending' ? searchParams.tu_dong : undefined, qua_han: searchParams.qua_han === '1' && status === 'pending' ? '1' : undefined, sap_hoc: searchParams.sap_hoc === '1' && status === 'pending' ? '1' : undefined, owner: /^\d+$/.test(searchParams.owner ?? '') ? searchParams.owner : undefined, tim: (searchParams.tim ?? '').trim().slice(0, 60) || undefined };
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
  const [r, oa] = await Promise.all([api<ListRes>(`/zalo-tasks?${qs}`), api<{ unlinked: Unlinked[]; windowHours: number }>('/zalo-oa/contacts')]);
  const items = r.data?.items ?? [], sum = r.data?.summary ?? { pending: 0, doneToday: 0, skippedToday: 0, overdue: 0 }, un = oa.data?.unlinked ?? [];
  const c: Counts = r.data?.counts ?? { total: 0, can_gui_tay: 0, cho_n8n: 0, qua_han: 0, sap_hoc: 0, loai: {} }, owners = r.data?.owners ?? [], guiNhanh = !!r.data?.guiNhanh;
  /** Link giữ các bộ lọc khác, đổi (hoặc bỏ khi bấm lại) một bộ lọc. */
  const href = (k: (typeof KEYS)[number], v?: string) => adminUrl('bao-zalo', { ...f, [k]: f[k] === v ? undefined : v });
  const filtered = !!(f.loai || f.tu_dong || f.qua_han || f.sap_hoc || f.owner || f.tim), pend = status === 'pending';
  return (
    <>
      <PageHeader me={me} slug="bao-zalo" title="Báo khách qua Zalo" pending={shell.pending} />
      <Alert tone="success">Tin cần báo cho học viên qua Zalo (khách chọn nhận qua Zalo, chưa cài/lâu không mở app, chưa có số điện thoại, hoặc hệ thống không tự gửi được). Mỗi thẻ ghi rõ <strong>tình trạng gửi</strong>: <em>hệ thống sẽ tự gửi</em> thì không cần làm gì (tránh gửi trùng); <em>cần gửi tay</em> thì bấm <strong>Gửi ngay</strong> (gửi miễn phí qua Zalo trung tâm trước; không được thì mới hỏi gửi tin trả phí); <em>tin đã qua ngày</em> thì bấm Bỏ qua, hoặc Sao chép → Mở Zalo → <em>Đã báo</em>.</Alert>
      {pend ? (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Link href={href('tu_dong', 'can_gui_tay')} className={cn('rounded-xl border-2 p-3', f.tu_dong === 'can_gui_tay' ? 'border-amber-500 bg-amber-100' : 'border-amber-300 bg-amber-50')}><div className="text-2xl font-bold text-amber-900">{c.can_gui_tay}</div><div className="text-[13px] font-semibold text-amber-900">Cần gửi tay</div><div className="text-xs text-amber-800">nhân viên phải xử lý</div></Link>
          <Link href={href('tu_dong', 'cho_n8n')} className={cn('rounded-xl border p-3', f.tu_dong === 'cho_n8n' ? 'border-sky-500 bg-sky-100' : 'border-sky-200 bg-sky-50')}><div className="text-2xl font-bold text-sky-900">{c.cho_n8n}</div><div className="text-[13px] font-semibold text-sky-900">Hệ thống sẽ tự gửi</div><div className="text-xs text-sky-800">không cần làm gì</div></Link>
          <Link href={href('qua_han', '1')} className={cn('rounded-xl border p-3', f.qua_han ? 'border-red-500 bg-red-100' : 'border-red-200 bg-red-50')}><div className="text-2xl font-bold text-danger">{c.qua_han}</div><div className="text-[13px] font-semibold text-danger">Quá hạn báo</div><div className="text-xs text-red-800">chờ quá 2 giờ hoặc sắp học</div></Link>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><div className="text-2xl font-bold text-emerald-800">{sum.doneToday}</div><div className="text-[13px] font-semibold text-emerald-800">Đã báo hôm nay</div><div className="text-xs text-emerald-700">{sum.skippedToday} bỏ qua</div></div>
        </div>
      ) : <p className="mb-3 mt-0 text-sm"><strong>Hôm nay:</strong> {sum.pending} đang chờ · {sum.doneToday} đã báo · {sum.skippedToday} bỏ qua</p>}
      {me.role === 'admin' ? <GuiNhanhHook daNhap={guiNhanh} /> : null}
      {me.role === 'admin' ? <BoQuaTruoc /> : null}
      <nav aria-label="Trạng thái" className="mb-2 flex flex-wrap gap-2">
        {STATUS.map(([k, l]) => <Link key={k} href={adminUrl('bao-zalo', { status: k, mine: mine ? 1 : undefined })} aria-current={k === status ? 'page' : undefined} className={cn(chip, on(k === status))}>{l}</Link>)}
        {me.role === 'sap_lich' ? <Link href={href('mine', '1')} className={cn(chip, mine ? 'border-brand bg-brand-soft text-brand' : 'border-slate-300 bg-white text-slate-700 hover:border-brand')}>{mine ? '✓ ' : ''}Chỉ việc của tôi</Link> : null}
      </nav>
      <nav aria-label="Loại tin" className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-500">Loại tin:</span>
        {LOAI.map(([k, l]) => <Link key={k} href={href('loai', k)} aria-current={f.loai === k ? 'true' : undefined} className={cn(chip, on(f.loai === k), !c.loai[k] && f.loai !== k && 'opacity-50')}>{l} ({c.loai[k] ?? 0})</Link>)}
        {pend && c.het_han ? <Link href={href('tu_dong', 'het_han')} aria-current={f.tu_dong === 'het_han' ? 'true' : undefined} className={cn(chip, on(f.tu_dong === 'het_han'))}>Tin đã qua ngày ({c.het_han})</Link> : null}
        {pend ? <Link href={href('sap_hoc', '1')} aria-current={f.sap_hoc ? 'true' : undefined} className={cn(chip, on(!!f.sap_hoc))}>Sắp đến giờ học ({c.sap_hoc})</Link> : null}
      </nav>
      <form method="get" action="/admin/bao-zalo" className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        {(['status', 'mine', 'loai', 'tu_dong', 'qua_han', 'sap_hoc'] as const).map((k) => (f[k] ? <input key={k} type="hidden" name={k} value={f[k]} /> : null))}
        <label className="flex flex-col text-xs font-semibold text-slate-600">Tìm học viên<input name="tim" defaultValue={f.tim ?? ''} placeholder="Tên, SĐT hoặc mã HV-…" className="mt-1 min-h-[36px] min-w-[220px] rounded-lg border border-slate-300 px-2.5 text-sm font-normal" /></label>
        {owners.length ? <label className="flex flex-col text-xs font-semibold text-slate-600">Người phụ trách<select name="owner" defaultValue={f.owner ?? ''} className="mt-1 min-h-[36px] rounded-lg border border-slate-300 px-2 text-sm font-normal"><option value="">Tất cả</option>{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label> : null}
        <button type="submit" className="min-h-[36px] rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white">Lọc</button>
        {filtered ? <Link href={adminUrl('bao-zalo', { status, mine: mine ? 1 : undefined })} className="min-h-[36px] content-center text-xs font-semibold text-brand underline">Bỏ lọc</Link> : null}
      </form>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Đang hiện <strong>{items.length}</strong>{filtered ? <> / {c.total} mục (đã lọc)</> : <> mục</>}{items.length >= 200 ? ' – chỉ hiện 200 mục đầu, hãy lọc thêm.' : ''}</p>
      {un.length ? <UnlinkedContacts list={un} windowHours={oa.data.windowHours} /> : null}
      {!items.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{filtered ? 'Không có mục nào khớp bộ lọc.' : pend ? 'Không có học viên nào cần báo Zalo.' : 'Chưa có mục nào.'}</p> : null}
      {pend && items.length > 1 ? <div className="mb-3"><ConfirmForm action={zaloDoneAllAction} fields={{ ids: JSON.stringify(items.map((t) => t.id)) }} confirm={`Chỉ bấm khi bạn đã gửi Zalo cho cả ${items.length} học viên đang hiện${filtered ? ' (theo bộ lọc)' : ''}. Ghi nhận tất cả là đã báo?`} label={`Đã báo tất cả đang hiện (${items.length})`} variant="secondary" /></div> : null}
      {items.map((t) => <ZaloTask key={t.id} t={t} guiNhanh={guiNhanh} />)}
    </>
  );
}
