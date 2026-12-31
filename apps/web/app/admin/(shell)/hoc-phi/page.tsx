import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { MoneyInput } from '@/components/ui/MoneyInput';
import type { PickStudent } from '@/components/ui/StudentPicker';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy, numberFormat, todayVN } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { CollectForm, type PayOptions } from '@/components/fees/CollectForm';
import { DeleteReceipt, ReceiptCard, type ReceiptPreview, type ReceiptView } from '@/components/fees/ReceiptViews';
import { collectAction, deleteReceiptAction, remindDebtAction } from './actions';
import { HangFilter } from '@/components/ui/HangFilter';
import { parseHang } from '@/lib/hang';

export const metadata: Metadata = { title: 'Học phí / Công nợ' };

const HAN: Record<string, string> = { overdue: 'Quá hạn', soon: 'Sắp đến hạn', later: 'Chưa đến hạn', undated: 'Chưa định ngày', noschedule: 'Chưa lập lịch', extra: 'Chỉ nợ phí khác' };
const KEEP = ['q', 'hang', 'lop', 'han', 'tu', 'sx', 'pg', 's', 'tu_ngay', 'den_ngay', 'ht', 'loai', 'nguoi', 'paged'];
const ctl = 'min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-brand';
interface Debt { id: number; name: string; code: string; phone: string; license: string; className: string; total: number; paid: number; debt: number; status: string; lateDays: number; overdue: number; nextDue: string; nextAmount: number; lastPaid?: string; extra: number }
interface Receipt { id: number; kind: string; code: string; date?: string; student: string; studentCode: string; phone: string; license: string; className: string; amount: number; method: string; content: string; collector: string }
interface Data {
  summary: { count: number; debt: number; overdueCount: number; extraDebt: number; monthPaid: number }; debtLimit: number; debtTotal: number; debtPage: number; debts: Debt[]; classes: { id: number; name: string }[]; collectors: { id: number; name: string }[];
  receipts: Receipt[]; total: number; page: number; sum: number; search: string;
}

/** Học phí / Công nợ: tổng quan nợ, danh sách còn nợ (lọc, nhắc nợ) và lịch sử thu tiền. Thu tiền, in phiếu, biên lai, xóa/điều chỉnh vẫn là trang cũ. */
export default async function FeesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('hoc-phi');
  const action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
  const head = (title = 'Học phí / Công nợ') => <PageHeader me={me} slug="hoc-phi" title={title} pending={shell.pending} />;
  const back = (msg: string): never => redirect(adminUrl('hoc-phi', { msg, type: 'error' }));

  if (action === 'thu-tien') {
    const f = await api<{ token: string; students: PickStudent[]; options: PayOptions; selected: number; today: string }>(`/hoc-phi/form${searchParams.hoc_vien_id ? `?hoc_vien_id=${encodeURIComponent(searchParams.hoc_vien_id)}` : ''}`);
    if (f.status >= 400) redirect(adminUrl('dashboard', { msg: (f.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    return <>{head()}<CollectForm token={f.data.token} students={f.data.students} options={f.data.options} selected={f.data.selected} today={f.data.today} action={collectAction} /></>;
  }
  if (action === 'xoa-phieu') {
    if (me.role !== 'admin') redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
    const pr = await api<ReceiptPreview>(`/hoc-phi/delete-preview/${id}`);
    if (pr.status >= 400) back((pr.data as any)?.message || 'Phiếu thu không hợp lệ.');
    return <>{head('Xóa phiếu thu')}<DeleteReceipt p={pr.data} action={deleteReceiptAction.bind(null, id)} /></>;
  }
  if (action === 'bien-lai') {
    const rc = await api<ReceiptView>(`/hoc-phi/receipt/${id}`);
    if (rc.status >= 400) back('Phiếu thu không hợp lệ.');
    return <>{head()}<ReceiptCard p={rc.data} /></>;
  }
  const q = new URLSearchParams(); for (const k of KEEP) if (searchParams[k]) q.set(k, searchParams[k]!);
  const r = await api<Data>(`/hoc-phi${q.size ? `?${q}` : ''}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, S = d.summary, v = (k: string) => searchParams[k] ?? '', admin = me.role === 'admin', today = todayVN();
  const opt = (val: string, label: string, cur: string) => <option key={val} value={val}>{label}</option>;
  const pager = (total: number, page: number, key: string) => {
    const pages = Math.ceil(total / d.debtLimit); if (pages <= 1) return null;
    return <nav aria-label="Phân trang" className="mt-3 flex flex-wrap justify-center gap-1.5">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={adminUrl('hoc-phi', { ...Object.fromEntries([...q.entries()].filter(([k]) => k !== key)), [key]: n })} aria-current={n === page ? 'page' : undefined} className={`grid min-h-[34px] min-w-[34px] place-items-center rounded-lg border px-2 text-sm font-semibold ${n === page ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800 hover:border-brand'}`}>{n}</Link>)}</nav>;
  };
  const cell = (label: string, value: string, danger = false) => <div key={label} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3"><b className={`block text-xl tabular-nums ${danger ? 'text-danger' : 'text-slate-800'}`}>{value}</b><small className="text-[12.5px] text-slate-500">{label}</small></div>;
  return (
    <>
      <PageHeader me={me} slug="hoc-phi" title="Học phí / Công nợ" pending={shell.pending} actions={<LinkButton primary href={adminUrl('hoc-phi', { action: 'thu-tien' })}>+ Thu tiền</LinkButton>} />
      <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
        {cell('Hồ sơ còn nợ', numberFormat(S.count))}{cell('Tổng còn nợ học phí', `${numberFormat(S.debt)} đ`, S.debt > 0)}{cell('Quá hạn (số hồ sơ)', numberFormat(S.overdueCount), S.overdueCount > 0)}{cell('Còn nợ phí khác', `${numberFormat(S.extraDebt)} đ`)}{cell('Đã thu trong tháng', `${numberFormat(S.monthPaid)} đ`)}
      </div>

      <Card className="mb-5">
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Danh sách còn nợ</h2>
        <form method="get" className="mb-3 flex flex-wrap items-center gap-2">
          <input type="search" name="q" defaultValue={v('q')} placeholder="Tên, mã hồ sơ, SĐT, CCCD" aria-label="Tìm học viên còn nợ" className={`${ctl} w-full sm:w-60`} />
          {v('hang') ? <input type="hidden" name="hang" value={parseHang(v('hang')).join(',')} /> : null}
          <select name="lop" defaultValue={v('lop')} aria-label="Lớp" className={ctl}>{opt('', 'Tất cả lớp', '')}{d.classes.map((x) => opt(String(x.id), x.name, ''))}</select>
          <select name="han" defaultValue={v('han')} aria-label="Tình trạng hạn" className={ctl}>{opt('', 'Mọi tình trạng hạn', '')}{Object.entries(HAN).map(([k, l]) => opt(k, k === 'soon' ? 'Sắp đến hạn (≤ 7 ngày)' : l, ''))}</select>
          <MoneyInput name="tu" defaultValue={v('tu')} placeholder="Nợ từ (VNĐ)" hint={false} className={`${ctl} w-36`} />
          <select name="sx" defaultValue={v('sx') || 'debt'} aria-label="Sắp xếp" className={ctl}>{[['debt', 'Nợ nhiều nhất'], ['late', 'Quá hạn lâu nhất'], ['name', 'Tên A–Z'], ['newest', 'Hồ sơ mới nhất']].map(([k, l]) => opt(k, l, ''))}</select>
          <Button type="submit" variant="secondary">Lọc</Button><LinkButton href={adminUrl('hoc-phi')}>Xóa lọc</LinkButton><span className="text-sm text-slate-500 sm:ml-auto">{numberFormat(d.debtTotal)} hồ sơ</span>
        </form>
        <HangFilter url resetParams={['pg', 'paged']} className="mb-3" />
        <DataTable empty="Không có công nợ." head={['Học viên', 'Hạng / Lớp', 'Tổng học phí', 'Đã thu', 'Còn nợ', 'Tình trạng hạn', 'Thu gần nhất', 'Nợ phí khác', '']}
          rows={d.debts.map((s) => {
            const pct = s.total > 0 ? Math.min(100, Math.round((s.paid / s.total) * 100)) : 0;
            const due = s.status === 'overdue' ? `Trễ ${numberFormat(s.lateDays)} ngày · ${numberFormat(s.overdue)} đ` : s.status === 'soon' || s.status === 'later' ? `Hạn ${dmy(s.nextDue)} · ${numberFormat(s.nextAmount)} đ` : s.status === 'undated' ? `Chưa định ngày · ${numberFormat(s.nextAmount)} đ` : s.status === 'noschedule' ? 'Chưa có lịch đóng' : '';
            return [
              <span key="n"><a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id: s.id })}>{s.name}</a><small className="block text-slate-500">{[s.code, s.phone].filter(Boolean).join(' · ')}</small></span>,
              [s.license, s.className].filter(Boolean).join(' / ') || '—', numberFormat(s.total),
              <span key="p">{numberFormat(s.paid)}<span className="mt-1 block h-1.5 w-24 overflow-hidden rounded-full bg-slate-200"><i className="block h-full bg-emerald-600" style={{ width: `${pct}%` }} /></span><small className="text-slate-500">{pct}%</small></span>,
              <strong key="d" className="text-danger">{numberFormat(s.debt)}</strong>,
              <span key="h"><Tag tone={s.status === 'overdue' ? 'bad' : s.status === 'soon' ? 'warn' : 'neutral'}>{HAN[s.status] ?? ''}</Tag>{due ? <small className="block text-slate-500">{due}</small> : null}</span>,
              s.lastPaid ? dmy(s.lastPaid) : '—', s.extra ? numberFormat(s.extra) : '—',
              <div key="a" className="flex flex-wrap gap-1.5"><LinkButton primary href={adminUrl('hoc-phi', { action: 'thu-tien', hoc_vien_id: s.id })}>Thu tiền</LinkButton><ConfirmForm action={remindDebtAction} fields={{ id: s.id }} label="Nhắc nợ" variant="secondary" confirm="Gửi nhắc nợ cho học viên này (Zalo / Thư điện tử nếu đã bật)?" /></div>,
            ];
          })} />
        {pager(d.debtTotal, d.debtPage, 'pg')}
      </Card>

      <Card>
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch sử thu tiền</h2>
        <form method="get" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <input type="search" name="s" defaultValue={d.search} placeholder="Số phiếu, tên, mã hồ sơ, SĐT, nội dung phụ phí" aria-label="Tìm phiếu thu" className={`${ctl} w-full sm:w-72`} />
          <label className="flex items-center gap-1.5">Từ <input type="date" name="tu_ngay" defaultValue={v('tu_ngay')} className={ctl} /></label><label className="flex items-center gap-1.5">đến <input type="date" name="den_ngay" defaultValue={v('den_ngay')} className={ctl} /></label>
          <select name="ht" defaultValue={v('ht')} aria-label="Hình thức" className={ctl}>{opt('', 'Mọi hình thức', '')}{['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((x) => opt(x, x, ''))}</select>
          <select name="loai" defaultValue={v('loai')} aria-label="Loại" className={ctl}>{[['', 'Học phí + phụ phí'], ['tuition', 'Chỉ học phí'], ['extra', 'Chỉ phụ phí']].map(([k, l]) => opt(k, l, ''))}</select>
          <select name="nguoi" defaultValue={v('nguoi')} aria-label="Người thu" className={ctl}>{opt('', 'Mọi người thu', '')}{d.collectors.map((x) => opt(String(x.id), x.name, ''))}</select>
          <Button type="submit" variant="secondary">Lọc</Button>
          <LinkButton href={adminUrl('hoc-phi', { tu_ngay: `${today.slice(0, 8)}01`, den_ngay: today })}>Tháng này</LinkButton><LinkButton href={adminUrl('hoc-phi', { tu_ngay: today, den_ngay: today })}>Hôm nay</LinkButton><LinkButton href={adminUrl('hoc-phi')}>Xóa lọc</LinkButton>
        </form>
        <DataTable empty="Chưa có phiếu thu nào." head={['Phiếu', 'Ngày', 'Học viên', 'Hạng / Lớp', 'Số tiền', 'Hình thức', 'Nội dung', 'Người thu', '']}
          rows={d.receipts.map((p) => {
            const extra = p.kind === 'extra';
            return [
              <span key="c">{p.code}{extra ? <Tag tone="info" className="ml-1.5">Phụ phí</Tag> : null}</span>, p.date ? dmy(p.date) : '—',
              <span key="s">{p.student}<small className="block text-slate-500">{[p.studentCode, p.phone].filter(Boolean).join(' · ')}</small></span>,
              [p.license, p.className].filter(Boolean).join(' / ') || '—', numberFormat(p.amount), p.method, <span key="t" className="block max-w-[220px] truncate" title={p.content}>{p.content || '—'}</span>, p.collector,
              <div key="a" className="flex flex-wrap gap-1.5"><LinkButton href={adminUrl('phieu-thu', { id: p.id, loai: extra ? 'phu-phi' : undefined })}>In phiếu thu</LinkButton>
                {!extra ? <LinkButton href={adminUrl('hoc-phi', { action: 'bien-lai', id: p.id })}>Biên lai</LinkButton> : null}
                {!extra && admin && p.amount > 0 ? <>{isHiddenPage('dieu-chinh-dao-tao') ? null : <LinkButton href={adminUrl('hoc-phi', { action: 'dieu-chinh', id: p.id })}>Điều chỉnh</LinkButton>}<LinkButton href={adminUrl('hoc-phi', { action: 'xoa-phieu', id: p.id })}>Xóa</LinkButton></> : null}</div>,
            ];
          })} />
        <p className="mb-0 mt-3 text-sm font-bold text-slate-800">{numberFormat(d.total)} phiếu thu · Tổng thu theo bộ lọc: {numberFormat(d.sum)} đ</p>
        {pager(d.total, d.page, 'paged')}
      </Card>
    </>
  );
}
