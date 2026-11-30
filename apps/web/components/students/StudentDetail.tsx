import type { ReactNode } from 'react';
import { DocIntake, type DocItem } from '@/components/documents/DocIntake';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy, numberFormat } from '@/lib/format';
import { EXTRA_FEE_TYPES } from '@/lib/fees';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';
import { TheoryOfficeCard, type TheoryData } from './TheoryOfficeCard';

const LEGAL_RULES_SINCE = '2026-10-17';
export interface StudentDetailData {
  id: number; name: string; code: string; status: string; approver?: string; approvedAt?: string; className: string; isNew: boolean; upgrade: boolean;
  meta: Record<string, string>; checklist: Record<string, boolean>;
  items: { group: 'hoc' | 'thi'; label: string; ok: boolean; note: string; blocking: boolean }[];
  events: { at: string; actor: string; reason: string; lines: string[] }[]; documents: (DocItem & { group?: string })[]; operationToken: string;
  fees: Fees; curriculum: Curriculum;
}
export interface Fees {
  total: number; paid: number;
  schedule: { date?: string; amount: number; paid: number; remaining: number; overdue: boolean }[];
  extra: { type: string; due: string; amount: number; settled: number; remaining: number; status: string; note: string }[];
  receipts: { code: string; date: string; amount: number; method: string; note: string; allocation: string }[];
}
export interface Curriculum {
  course?: { id: number; title: string }; hasRows?: boolean; upgradeFrom?: string; canEditOnline?: boolean; token?: string; onlineHours?: number;
  lines?: { name: string; required: boolean; note?: string; amount: string; learned: string; badge: [string, string] }[];
}
type Act = (p: FormState, f: FormData) => Promise<FormState>;
const vnd = (n: number) => `${numberFormat(n)} đ`;
const Cell = ({ label, v }: { label: string; v: unknown }) => <div className="min-w-0"><small className="block text-xs text-slate-500">{label}</small><span className="break-words text-sm text-slate-800">{v === undefined || v === null || String(v) === '' ? '—' : String(v)}</span></div>;
const Fold = ({ id, title, badge, children, open }: { id?: string; title: string; badge?: ReactNode; children: ReactNode; open?: boolean }) => (
  <details id={id} open={open} className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white"><summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-[15px] font-bold text-slate-800">{title}{badge}</summary><div className="px-4 pb-4">{children}</div></details>
);
const Stat = ({ k, v, sub }: { k: string; v: string; sub?: ReactNode }) => <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3"><small className="block text-[12.5px] text-slate-500">{k}</small><b className="block text-lg tabular-nums text-slate-800">{v}</b>{sub}</div>;

/** Hồ sơ học viên: tóm tắt, thông tin, kiểm tra tiếp nhận, giấy tờ, hồ sơ theo quy định, lịch lý thuyết, nội dung học, học phí và lịch sử. */
export function StudentDetail({ d, office, scheduler, docsAction, hoursAction, theory }: { d: StudentDetailData; office: boolean; scheduler: boolean; docsAction: Act; hoursAction: Act; theory: TheoryData | null }) {
  const m = d.meta, id = d.id, showFees = !scheduler, f = d.fees, cu = d.curriculum;
  const checkOk = Object.values(d.checklist).filter(Boolean).length, checkAll = Object.keys(d.checklist).length;
  const lacking = d.items.filter((it) => !it.ok), blocking = lacking.filter((it) => it.blocking).length;
  const debt = showFees ? Math.max(0, f.total - f.paid) : 0, overdue = showFees ? f.schedule.reduce((a, r) => a + (r.overdue ? r.remaining : 0), 0) : 0;
  const tone = d.status === 'Đang học' ? 'info' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(d.status) ? 'ok' : 'neutral';
  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-full bg-brand-soft text-2xl font-bold text-brand">{[...d.name][0] ?? ''}</div>
          <div className="min-w-0 flex-1 basis-60"><h2 className="m-0 text-xl font-bold text-slate-800">{d.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500"><span>{d.code}</span><Tag tone={tone}>{d.status || 'Chưa xác định'}</Tag><span>· {d.className ? `Lớp ${d.className}` : 'Chưa xếp lớp'}</span>{m.chi_nhanh ? <span>· {m.chi_nhanh}</span> : null}{m.hang_dang_ky ? <span>· Hạng {m.hang_dang_ky}</span> : null}</div></div>
          <div className="flex flex-wrap gap-2"><LinkButton href={adminUrl('hoc-vien')}>← Danh sách học viên</LinkButton>{office ? <LinkButton primary href={adminUrl('hoc-vien', { action: 'sua', id })}>Sửa hồ sơ</LinkButton> : null}</div>
        </div>
      </Card>
      <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
        <Stat k="Hồ sơ tiếp nhận" v={`${checkOk}/${checkAll} đạt`} /><Stat k="Theo quy định" v={lacking.length ? `${lacking.length} mục cần bổ sung` : 'Đủ'} />
        {showFees ? <><Stat k="Tổng học phí" v={vnd(f.total)} /><Stat k="Đã đóng" v={vnd(f.paid)} /><Stat k="Còn phải đóng" v={vnd(debt)} sub={overdue > 0 ? <span className="text-xs font-semibold text-danger">Quá hạn {vnd(overdue)}</span> : null} /></> : null}
      </div>
      <Card className="mb-4"><div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <Cell label="CCCD" v={m.cccd} /><Cell label="Ngày sinh" v={m.ngay_sinh} /><Cell label="Giới tính" v={m.gioi_tinh} /><Cell label="Điện thoại" v={m.sdt} /><Cell label="Thư điện tử" v={m.email} /><Cell label="Hạng đăng ký" v={m.hang_dang_ky} />
        <Cell label="Chi nhánh" v={m.chi_nhanh} /><Cell label="Lớp hiện tại" v={d.className || 'Chưa xếp lớp'} /><Cell label="Nguồn tuyển sinh" v={m.source} />
        <Cell label="Giấy khám sức khỏe" v={[m.gks_so, m.gks_han ? `hạn ${dmy(m.gks_han)}` : ''].filter(Boolean).join(' · ')} /><Cell label="GPLX" v={[m.gplx_so, m.gplx_ngay_cap ? `cấp ${dmy(m.gplx_ngay_cap)}` : ''].filter(Boolean).join(' · ')} /><Cell label="Duyệt hồ sơ" v={[d.approver, d.approvedAt].filter(Boolean).join(' · ') || 'Chưa ghi nhận'} />
        <div className="sm:col-span-2 lg:col-span-3"><Cell label="Địa chỉ" v={m.dia_chi} /></div>{m.ghi_chu ? <div className="sm:col-span-2 lg:col-span-3"><Cell label="Ghi chú" v={m.ghi_chu} /></div> : null}
      </div></Card>

      <Fold title="Kiểm tra hồ sơ tiếp nhận" badge={<Tag tone={checkOk === checkAll ? 'ok' : 'bad'}>{checkOk}/{checkAll}</Tag>}>
        <p className="mb-2 mt-0 text-[13px] text-slate-500">Kiểm tra thông tin tiếp nhận; điều kiện đào tạo và dự thi theo dõi ở mục tiến độ.</p>
        <div className="flex flex-wrap gap-1.5">{Object.entries(d.checklist).map(([label, ok]) => <span key={label} className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-danger'}`}>{ok ? '✓' : '✗'} {label}</span>)}</div>
      </Fold>

      <Fold id="giay-to" title="Giấy tờ đã nộp" badge={<Tag>{d.documents.length} loại</Tag>}>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Bản giấy và bản scan có thể lưu cùng một giấy tờ. Tick “Đã nhận bản giấy” để ghi nhận tiếp nhận; chỉ tick “Đã kiểm tra bản giấy hợp lệ” sau khi đối chiếu. Tải scan PDF/JPG/PNG/WebP (tối đa 15 MB); file mới chờ kiểm tra tại Kho hồ sơ số; CCCD tải đủ 2 mặt. Giấy tờ bắt buộc theo <a className="font-semibold text-brand hover:underline" href={adminUrl('cai-dat-giay-to')}>Cài đặt → Giấy tờ theo hạng</a>.</p>
        {office ? (
          <ActionForm action={docsAction} submit="Lưu giấy tờ" encType="multipart/form-data"><input type="hidden" name="operation_token" value={d.operationToken} /><input type="hidden" name="business_action" value="document_intake" /><DocIntake docs={d.documents} /></ActionForm>
        ) : <DocIntake docs={d.documents} admin={false} />}
      </Fold>

      <Fold title="Hồ sơ theo quy định hiện hành" badge={lacking.length ? <Tag tone={blocking ? 'bad' : 'neutral'}>{lacking.length} cần bổ sung</Tag> : <Tag tone="ok">Đủ</Tag>}>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Theo Điều 13–14 Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD), hồ sơ dự sát hạch theo Thông tư 108/2026/TT-BCA và Điều 59–60 Luật TTATGT đường bộ.{d.isNew ? '' : <strong> Hồ sơ tiếp nhận trước {dmy(LEGAL_RULES_SINCE)}: mục thiếu chỉ cảnh báo, không chặn.</strong>}</p>
        <DataTable head={['Giai đoạn', 'Yêu cầu', 'Kết quả', 'Ghi chú']} rows={d.items.map((it) => [it.group === 'hoc' ? 'Hồ sơ học' : 'Dự sát hạch', it.label, <Tag key="k" tone={it.ok ? 'ok' : it.blocking ? 'bad' : 'warn'}>{it.ok ? 'Đạt' : it.blocking ? 'Thiếu / chưa đạt' : 'Cần bổ sung'}</Tag>, it.note])} />
        <div className="mt-3 flex flex-wrap gap-2"><LinkButton href={adminUrl('in-don', { id, mau: 'x' })}>In đơn đề nghị học lái xe (Phụ lục X)</LinkButton>{d.upgrade ? <LinkButton href={adminUrl('in-don', { id, mau: 'xi' })}>In bản khai thời gian lái xe an toàn (Phụ lục XI)</LinkButton> : null}</div>
      </Fold>

      {office && theory ? <TheoryOfficeCard studentId={id} p={theory} /> : null}

      <Fold id="noi-dung-hoc" title="Nội dung học" badge={cu.lines ? <Tag>{cu.lines.length} mục</Tag> : null}>
        {!cu.course ? <p className="m-0 text-sm text-slate-500">Chưa xác định được khóa học của học viên (chọn hạng/lớp có liên kết khóa học).</p>
          : !cu.hasRows ? <p className="m-0 text-sm text-slate-500">Khóa <strong>{cu.course.title}</strong> chưa cấu hình nội dung học.</p> : (
          <>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Theo khóa <strong>{cu.course.title}</strong>{cu.upgradeFrom ? ` · nâng từ hạng ${cu.upgradeFrom}` : ''}. Danh sách được chốt khi đăng ký. Số đã học chỉ tính các buổi giáo viên đã điểm danh “Có mặt”; mỗi buổi chỉ thuộc một hạng mục nên không bị cộng trùng. Giờ ban đêm là phần thời gian trong khung 18:00–05:00 của buổi đường trường.</p>
            <DataTable head={['Nội dung', 'Yêu cầu', 'Đã học', 'Tình trạng']} rows={(cu.lines ?? []).map((l) => [<span key="n"><strong>{l.name}</strong>{l.required ? <Tag tone="warn" className="ml-1.5">Bắt buộc</Tag> : null}{l.note ? <small className="block text-slate-500">{l.note}</small> : null}</span>, l.amount, l.learned, <Tag key="b" tone={l.badge[0] === 'green' ? 'ok' : l.badge[0] === 'red' ? 'bad' : 'neutral'}>{l.badge[1]}</Tag>])} />
            {cu.canEditOnline ? <div className="mt-3"><ActionForm action={hoursAction} submit="Lưu giờ online" className="max-w-sm"><input type="hidden" name="operation_token" value={cu.token} /><input type="hidden" name="business_action" value="online_hours" /><BizField name="online_hours" f={{ label: 'Giờ học lý thuyết online đã hoàn thành', value: String(Number(cu.onlineHours) || 0) }} /></ActionForm></div> : null}
          </>
        )}
      </Fold>

      {showFees ? (
        <Fold title="Học phí và các lần thanh toán" open={overdue > 0} badge={debt > 0 ? <Tag tone={overdue > 0 ? 'bad' : 'neutral'}>Còn {vnd(debt)}</Tag> : <Tag tone="ok">Đã đóng đủ</Tag>}>
          <p className="mb-2 mt-0 text-sm">Tổng học phí: <strong>{vnd(f.total)}</strong> · Đã đóng ròng: <strong>{vnd(f.paid)}</strong> · Còn phải đóng: <strong>{vnd(debt)}</strong></p>
          {overdue > 0 ? <div role="alert" className="mb-3 rounded-lg bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">Học phí đã quá hạn: <strong>{vnd(overdue)}</strong>. Vui lòng thanh toán hoặc liên hệ trung tâm để đối soát.</div> : null}
          {f.schedule.length ? <><h3 className="mb-2 mt-3 text-sm font-bold">Lịch đóng học phí</h3><DataTable head={['Đợt', 'Hạn đóng', 'Phải đóng', 'Đã phân bổ', 'Còn lại', 'Trạng thái']} rows={f.schedule.map((r, i) => [`Đợt ${i + 1}`, r.date || 'Chưa định ngày', vnd(r.amount), vnd(r.paid), vnd(r.remaining), r.overdue ? 'Quá hạn' : r.remaining > 0 ? (r.date ? 'Chưa đến hạn' : 'Chưa định ngày') : 'Đã đóng đủ'])} /></> : <p className="text-sm text-slate-500">Chưa thiết lập các đợt đóng học phí.</p>}
          {f.extra.length ? <><h3 className="mb-1 mt-4 text-sm font-bold">Khoản phí khác</h3><p className="mb-2 mt-0 text-[13px] text-slate-500">Tổng: {vnd(f.extra.reduce((a, r) => a + r.amount, 0))} · Đã thu: {vnd(f.extra.reduce((a, r) => a + r.settled, 0))} · Còn phải thu: {vnd(f.extra.reduce((a, r) => a + r.amount - r.settled, 0))}</p>
            <DataTable head={['Khoản phí', 'Hạn đóng', 'Số tiền', 'Đã thu', 'Còn lại', 'Trạng thái', 'Ghi chú']} rows={f.extra.map((r) => [EXTRA_FEE_TYPES[r.type] ?? 'Khoản khác', r.due, vnd(r.amount), vnd(r.settled), vnd(r.remaining), r.status, r.note])} />
            {!isHiddenPage('tai-san-cong-no') ? <p className="mb-0 mt-2 text-sm"><a className="font-semibold text-brand hover:underline" href={adminUrl('tai-san-cong-no')}>Thu khoản phí tại Tài sản / công nợ</a></p> : null}</> : null}
          <h3 className="mb-2 mt-4 text-sm font-bold">Lịch sử phiếu thu</h3>
          <DataTable empty="Chưa có phiếu thu." head={['Phiếu thu', 'Ngày thu', 'Số tiền', 'Phương thức', 'Ghi chú', 'Phân bổ khi thu']} rows={f.receipts.map((r) => [r.code, r.date, vnd(r.amount), r.method, r.note, r.allocation])} />
          {office ? <div className="mt-3"><LinkButton primary href={adminUrl('hoc-phi', { action: 'thu-tien', hoc_vien_id: id })}>+ Thu tiền</LinkButton></div> : null}
        </Fold>
      ) : null}

      <Fold title="Lịch sử hồ sơ" badge={<Tag>{d.events.length}</Tag>}>
        <DataTable empty="Chưa có lịch sử theo dõi mới. Các thay đổi từ trước vẫn nằm trong nhật ký hệ thống nếu đã được ghi nhận." head={['Thời điểm', 'Người thực hiện', 'Thay đổi', 'Lý do / ghi chú']} rows={d.events.map((e) => [e.at, e.actor, e.lines.length ? e.lines.join('; ') : 'Cập nhật thông tin hồ sơ', e.reason || '—'])} />
      </Fold>
    </>
  );
}
