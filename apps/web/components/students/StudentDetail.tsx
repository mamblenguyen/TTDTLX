import type { ReactNode } from 'react';
import { DocIntake, type DocItem } from '@/components/documents/DocIntake';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { Button } from '@/components/ui/Button';
import { bangVeAction, docsCompleteAction, hoSoThuAction } from '@/app/admin/(shell)/hoc-vien/actions';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy, dmyHmVN, numberFormat } from '@/lib/format';
import { EXTRA_FEE_TYPES } from '@/lib/fees';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { adminUrl } from '@/lib/urls';
import { type ZaloOa, zaloOaCau } from '@/lib/zalo-oa';
import type { FormState } from '@/types/auth';
import { TheoryOfficeCard, type TheoryData } from './TheoryOfficeCard';
import { SanThoLinkCard } from './SanThoLinkCard';
import { RuocStudentCard } from './RuocStudentCard';
import { TinZaloCard } from './TinZaloCard';
import { BuocTiepTheo, type BuocHocVien } from './BuocTiepTheo';

const LEGAL_RULES_SINCE = '2026-10-17';
export interface StudentDetailData {
  id: number; name: string; code: string; status: string; approver?: string; approvedAt?: string; className: string; isNew: boolean; upgrade: boolean;
  /** Đang ở bước nào, cần làm gì tiếp (chỉ người quản lý). */
  buoc?: BuocHocVien | null;
  meta: Record<string, string>; checklist: Record<string, boolean>;
  /** Chỉ người quản lý (quản trị, sắp lịch); chỉ để xem. */
  zaloOa?: ZaloOa | null; hoSoThu?: boolean; bang?: { at: string; nhanTu: string; diaDiem: string; giayTo: string[] } | null;
  examReadiness?: { ready: boolean; missing: number; policy: string; docsComplete?: { at: string; by: number } | null; checks: { group: string; label: string; ok: boolean; note?: string; warn?: boolean }[] } | null;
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
export function StudentDetail({ d, office, scheduler, docsAction, links, theory }: { d: StudentDetailData; office: boolean; scheduler: boolean; docsAction: Act; links: { progress: boolean; fees: boolean; audit: boolean; exams?: boolean }; theory: TheoryData | null }) {
  const m = d.meta, id = d.id, showFees = !scheduler, f = d.fees, cu = d.curriculum;
  const checkOk = Object.values(d.checklist).filter(Boolean).length, checkAll = Object.keys(d.checklist).length;
  const lacking = d.items.filter((it) => !it.ok), blocking = lacking.filter((it) => it.blocking).length;
  const debt = showFees ? Math.max(0, f.total - f.paid) : 0, overdue = showFees ? f.schedule.reduce((a, r) => a + (r.overdue ? r.remaining : 0), 0) : 0;
  const tone = d.status === 'Đang học' ? 'info' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(d.status) ? 'ok' : 'neutral';
  const er = office ? d.examReadiness : null, erGroups = er ? [...new Set(er.checks.map((c) => c.group))] : [];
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
      {office && d.buoc ? <BuocTiepTheo b={d.buoc} duoc={(q) => (q === 'hoc-phi' ? links.fees : q === 'sat-hach' ? !!links.exams : true)} /> : null}
      {er ? (
        <Fold title="Điều kiện dự thi sát hạch" open={er.ready || !d.buoc || d.buoc.so >= 5} badge={<Tag tone={er.ready ? 'ok' : 'neutral'}>{er.ready ? 'Đủ điều kiện' : `Chưa đủ (${er.missing} mục)`}</Tag>}>
          <p className="mb-2 mt-0 text-xs text-slate-500">Chỉ cần đủ trước khi đi thi. Chỉ người quản lý xem; không gửi thông báo cho học viên.</p>
          <div className="grid gap-3 sm:grid-cols-2">{erGroups.map((g) => (
            <div key={g}><div className="mb-1 text-[13px] font-bold text-slate-600">{g}</div>
              <ul className="m-0 list-none space-y-1 p-0 text-sm">{er.checks.filter((c) => c.group === g).map((c) => (
                <li key={g + c.label} className="flex items-start gap-2"><span aria-hidden="true" className={c.ok ? (c.warn ? 'text-amber-600' : 'text-emerald-600') : 'text-red-600'}>{c.ok ? (c.warn ? '⚠' : '✓') : '✗'}</span><span className={c.ok && !c.warn ? 'text-slate-700' : c.warn ? 'text-amber-800' : 'text-red-700'}><span className="sr-only">{c.ok ? (c.warn ? 'Cảnh báo: ' : 'Đã đủ: ') : 'Chưa đủ: '}</span>{c.label}{c.note ? <small className="ml-1 text-slate-500">({c.note})</small> : null}</span></li>
              ))}</ul></div>
          ))}</div>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            {er.docsComplete ? <><Tag tone="ok">Đã đánh dấu đủ giấy tờ</Tag><span className="text-xs text-slate-500">{er.docsComplete.at ? 'từ ' + new Date(er.docsComplete.at).toLocaleDateString('vi-VN') : ''}</span><ConfirmForm action={docsCompleteAction} fields={{ id, on: 0 }} label="Bỏ đánh dấu" confirm="Bỏ đánh dấu đủ giấy tờ? Hệ thống sẽ kiểm tra lại từng giấy tờ." /></>
              : <><ConfirmForm action={docsCompleteAction} fields={{ id, on: 1 }} label="✓ Đủ giấy tờ" variant="primary" confirm="Xác nhận đã nhận và đối chiếu đủ giấy tờ bản giấy của học viên này? Không cần nhập số CCCD, số và hạn giấy khám." /><span className="text-xs text-slate-500">Hoặc tick “Đã nhận bản giấy” từng giấy tờ ở mục Giấy tờ bên dưới.</span></>}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3 text-[13px]">
            {d.hoSoThu ? <><Tag tone="warn">Hồ sơ thử</Tag><ConfirmForm action={hoSoThuAction} fields={{ id, on: 0 }} label="Bỏ đánh dấu hồ sơ thử" confirm="Bỏ đánh dấu hồ sơ thử? Hồ sơ sẽ tính vào số liệu Tổng quan và Học phí." /></>
              : <ConfirmForm action={hoSoThuAction} fields={{ id, on: 1 }} label="Đánh dấu hồ sơ thử" confirm="Đánh dấu đây là hồ sơ thử? Hồ sơ sẽ không tính vào Tổng quan và Học phí; tin tự động được gắn nhãn thử." />}
            {d.bang ? <><Tag tone="ok">Bằng đã về</Tag><span className="text-xs text-slate-500">{d.bang.nhanTu ? 'nhận từ ' + d.bang.nhanTu.split('-').reverse().join('/') : ''}{d.bang.diaDiem ? ' · ' + d.bang.diaDiem : ''}</span><ConfirmForm action={bangVeAction} fields={{ id, on: 0 }} label="Bỏ đánh dấu bằng về" confirm="Bỏ đánh dấu bằng đã về? Hệ thống sẽ ngừng báo học viên đến nhận bằng." /></>
              : <form action={bangVeAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="id" value={id} /><input type="hidden" name="on" value="1" /><label className="grid gap-0.5 font-bold text-slate-600">Nhận bằng từ ngày<input type="date" name="nhanTu" className="min-h-[36px] rounded-lg border border-slate-300 px-2 font-normal" /></label><label className="grid gap-0.5 font-bold text-slate-600">Địa điểm nhận<input type="text" name="diaDiem" maxLength={200} className="min-h-[36px] rounded-lg border border-slate-300 px-2 font-normal" /></label><label className="grid gap-0.5 font-bold text-slate-600">Giấy tờ mang theo<input type="text" name="giayTo" placeholder="cách nhau dấu phẩy" className="min-h-[36px] rounded-lg border border-slate-300 px-2 font-normal" /></label><Button type="submit" size="sm">Bằng đã về</Button></form>}
          </div>
          {d.status === 'Đang học' && er.ready ? <p className="mb-0 mt-3 text-[13px] text-slate-600">Học viên đã đủ điều kiện. Chuyển sang <strong>Chờ thi</strong> hoặc lập đợt sát hạch ở trang Sát hạch.</p> : null}
        </Fold>
      ) : null}
      <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-3">
        <Stat k="Hồ sơ tiếp nhận" v={`${checkOk}/${checkAll} đạt`} /><Stat k="Theo quy định" v={lacking.length ? `${lacking.length} mục cần bổ sung` : 'Đủ'} />
        {showFees ? <><Stat k="Tổng học phí" v={vnd(f.total)} /><Stat k="Đã đóng" v={vnd(f.paid)} /><Stat k="Còn phải đóng" v={vnd(debt)} sub={overdue > 0 ? <span className="text-xs font-semibold text-danger">Quá hạn {vnd(overdue)}</span> : null} /></> : null}
      </div>
      <Card className="mb-4"><div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <Cell label="CCCD" v={m.cccd} /><Cell label="Ngày sinh" v={m.ngay_sinh} /><Cell label="Giới tính" v={m.gioi_tinh} /><Cell label="Điện thoại" v={m.sdt} />{d.zaloOa ? <Cell label="Zalo trung tâm" v={zaloOaCau(d.zaloOa)} /> : null}<Cell label="Thư điện tử" v={m.email} /><Cell label="Hạng đăng ký" v={m.hang_dang_ky} />
        <Cell label="Chi nhánh" v={m.chi_nhanh} /><Cell label="Ngày nhập hồ sơ" v={dmyHmVN(m.ngay_nhap)} /><Cell label="Trường đào tạo" v={m.truong ? `${m.truong}${m.truong_theo_khoa ? ` (theo khóa ${d.className})` : ''}` : 'Chưa chọn (gửi link chung)'} /><Cell label="Lớp hiện tại" v={d.className || 'Chưa xếp lớp'} /><Cell label="Nguồn tuyển sinh" v={m.source} />
        <Cell label="Giấy khám sức khỏe" v={[m.gks_so, m.gks_han ? `hạn ${dmy(m.gks_han)}` : ''].filter(Boolean).join(' · ')} /><Cell label="GPLX" v={[m.gplx_so, m.gplx_ngay_cap ? `cấp ${dmy(m.gplx_ngay_cap)}` : ''].filter(Boolean).join(' · ')} /><Cell label="Duyệt hồ sơ" v={[d.approver, d.approvedAt].filter(Boolean).join(' · ') || 'Chưa ghi nhận'} />
        <div className="sm:col-span-2 lg:col-span-3"><Cell label="Địa chỉ" v={m.dia_chi} /></div><Cell label="Tỉnh nơi ở" v={m.tinh_noi_o || (m.tinh_noi_o_goi_y ? `${m.tinh_noi_o_goi_y} (gợi ý, chưa xác nhận)` : 'Chưa xác nhận')} /><Cell label="Vị trí đón (học viên báo)" v={m.vi_tri_don || m.vi_tri_don_toa_do || 'Chưa báo'} /><Cell label="Nơi đăng ký" v={m.tinh ? `Văn phòng ${m.tinh}` : 'Cần Thơ'} /><Cell label="Rước" v={m.ruoc === 'khong' ? 'Không rước (tự đi)' : 'Có rước'} />{m.ghi_chu ? <div className="sm:col-span-2 lg:col-span-3"><Cell label="Ghi chú" v={m.ghi_chu} /></div> : null}
      </div></Card>
      {office ? <TinZaloCard id={id} /> : null}
      {office ? <RuocStudentCard id={id} /> : null}

      <Fold title="Kiểm tra hồ sơ tiếp nhận" badge={<Tag tone={checkOk === checkAll ? 'ok' : 'bad'}>{checkOk}/{checkAll}</Tag>}>
        <p className="mb-2 mt-0 text-[13px] text-slate-500">Kiểm tra thông tin tiếp nhận; điều kiện đào tạo và dự thi theo dõi ở mục tiến độ.</p>
        <div className="flex flex-wrap gap-1.5">{Object.entries(d.checklist).map(([label, ok]) => <span key={label} className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-danger'}`}>{ok ? '✓' : '✗'} {label}</span>)}</div>
      </Fold>

      <Fold id="giay-to" title="Giấy tờ đã nộp" badge={<Tag>{d.documents.length} loại</Tag>}>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Bản giấy và bản scan có thể lưu cùng một giấy tờ. Tick “Đã nhận bản giấy” để ghi nhận tiếp nhận; chỉ tick “Đã kiểm tra bản giấy hợp lệ” sau khi đối chiếu. Tải scan PDF/JPG/PNG/WebP (tối đa 15 MB); file mới sẽ chờ kiểm tra; CCCD tải đủ 2 mặt. Giấy tờ bắt buộc theo <a className="font-semibold text-brand hover:underline" href={adminUrl('cai-dat-giay-to')}>Cài đặt → Giấy tờ theo hạng</a>.</p>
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
      {office && d.status === 'Đang học' ? <SanThoLinkCard studentId={id} /> : null}

      <Card className="mb-4">
        <h2 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Theo dõi học viên</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Tiến độ học, học phí và lịch sử thay đổi được xem và cập nhật ở các trang quản lý riêng.</p>
        <div className="flex flex-wrap gap-2">
          {links.progress ? <LinkButton href={adminUrl('tien-do', { action: 'xem', id })}>Tiến độ học</LinkButton> : null}
          {showFees && links.fees ? <LinkButton href={adminUrl('hoc-phi', { q: d.code })}>Học phí / Thu tiền</LinkButton> : null}
          {links.audit ? <LinkButton href={adminUrl('nhat-ky', { module: 'hoc-vien', entity: id })}>Lịch sử thay đổi (Nhật ký)</LinkButton> : null}
        </div>
      </Card>

    </>
  );
}
