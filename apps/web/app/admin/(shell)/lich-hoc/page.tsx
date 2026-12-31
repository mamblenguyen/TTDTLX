import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy, numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { saveLessonAction, sendZaloOaAction } from './actions';

export const metadata: Metadata = { title: 'Lịch học / Lịch thi' };

const TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const CATS: [string, string][] = [['sa_hinh', 'Thực hành sa hình'], ['duong_truong', 'Thực hành đường trường (DAT)'], ['thi_thu', 'Thực hành thi thử']];
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
type Named = { id: number; name: string };
interface Table { rows: { id: number; date?: string; start: string; end: string; className?: string; type: string; content: string; noPush?: number }[]; classes: Named[]; lop: number; hide: boolean; total: number; limit: number; canSendZalo: boolean }
interface Ev { id?: number; revision?: string; class_id?: number; type?: string; date?: string; start?: string; end?: string; content?: string; student_id?: number; category?: string; teacher_id?: number; vehicle_id?: number; location?: string; distance?: number | string; attendance_locked?: boolean }

const Opt = ({ rows, ph }: { rows: Named[]; ph: string }) => <><option value="">{ph}</option>{rows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</>;

/** Lịch học / Lịch thi dạng bảng (bấm "Danh sách") và form thêm/sửa buổi học. Xếp lịch kéo-thả trên lưới vẫn là trang Lịch. */
export default async function LessonsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('lich-hoc');
  const action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
  // /lich-hoc trơn (không ?bang=1 và không thao tác) là lối vào cũ của Lịch cá nhân
  if (!action && !searchParams.bang) redirect(adminUrl('lich-ca-nhan'));
  const head = <PageHeader me={me} slug="lich-hoc" title="Lịch học / Lịch thi" pending={shell.pending} />;

  if (action === 'them' || action === 'sua') {
    const [cfg, one] = await Promise.all([api<{ classes: (Named & { license?: string })[]; students: (Named & { class_id: number })[]; teachers: Named[]; vehicles: Named[] }>('/calendar/config'), api<{ event?: Ev; token: string }>(`/calendar/event${id ? `?id=${id}` : ''}`)]);
    if (cfg.status >= 400 || one.status >= 400) redirect(adminUrl('dashboard', { msg: (cfg.data as any)?.message || (one.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    const e = one.data.event, d = cfg.data;
    if (action === 'sua' && !e) return <>{head}<p>Không tìm thấy buổi học.</p></>;
    if (e?.attendance_locked) return <>{head}<p className="text-sm">Buổi đã điểm danh, không đổi lịch trực tiếp. <a className="font-semibold text-brand hover:underline" href={adminUrl('lich-ca-nhan', { event: id })}>Xem trên lịch</a></p></>;
    const v = e ?? {}, classMap = new Map(d.classes.map((k) => [k.id, k.name]));
    return (
      <>
        {head}
        <Card>
          <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">{action === 'them' ? 'Thêm buổi học' : 'Sửa buổi học'}</h2>
          <ActionForm action={saveLessonAction.bind(null, action === 'sua' ? id : 0)} submit="Lưu" className="max-w-[900px]">
            {e ? <input type="hidden" name="calendar_revision" value={e.revision ?? ''} /> : <input type="hidden" name="operation_token" value={one.data.token} />}
            <div className="grid gap-x-5 sm:grid-cols-2">
              <div className="mb-4"><label htmlFor="l-lop" className={lab}>Lớp *</label><select id="l-lop" name="lop_id" required defaultValue={v.class_id ? String(v.class_id) : ''} className={select}><Opt rows={d.classes} ph="— Chọn lớp —" /></select></div>
              <div className="mb-4"><label htmlFor="l-loai" className={lab}>Loại buổi học</label><select id="l-loai" name="loai" defaultValue={v.type || 'Lý thuyết'} className={select}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              <BizField name="ngay" f={{ label: 'Ngày', type: 'date', required: true, value: v.date }} />
              <div className="grid grid-cols-2 gap-x-3"><BizField name="gio_bat_dau" f={{ label: 'Giờ bắt đầu', type: 'time', required: true, value: v.start }} /><BizField name="gio_ket_thuc" f={{ label: 'Giờ kết thúc', type: 'time', required: true, value: v.end }} /></div>
            </div>
            <BizField name="noi_dung" f={{ label: 'Nội dung (VD: Luật giao thông đường bộ - Chương 1)', value: v.content }} />
            <div className="grid gap-x-5 sm:grid-cols-2">
              <div className="mb-4"><label htmlFor="l-hv" className={lab}>Học viên (buổi thực hành: 1 học viên)</label><select id="l-hv" name="hoc_vien_id" defaultValue={v.student_id ? String(v.student_id) : ''} className={select}><option value="">— Không áp dụng —</option>{d.students.map((s) => <option key={s.id} value={s.id}>{`${s.name} · ${classMap.get(s.class_id) ?? ''}`}</option>)}</select></div>
              <div className="mb-4"><label htmlFor="l-hm" className={lab}>Hạng mục thực hành</label><select id="l-hm" name="hang_muc" defaultValue={v.category ?? ''} className={select}><option value="">— Không áp dụng —</option>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <div className="mb-4"><label htmlFor="l-gv" className={lab}>Giáo viên phụ trách buổi</label><select id="l-gv" name="giao_vien_id" defaultValue={v.teacher_id ? String(v.teacher_id) : ''} className={select}><Opt rows={d.teachers} ph="— Theo phân công lớp —" /></select></div>
              <div className="mb-4"><label htmlFor="l-xe" className={lab}>Xe tập lái</label><select id="l-xe" name="xe_id" defaultValue={v.vehicle_id ? String(v.vehicle_id) : ''} className={select}><Opt rows={d.vehicles} ph="— Không áp dụng —" /></select></div>
              <BizField name="san_tap" f={{ label: 'Sân tập / Bãi sát hạch', value: v.location }} /><BizField name="so_km" f={{ label: 'Số km thực hành', type: 'number', value: v.distance }} />
            </div>
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('lich-hoc', { bang: 1 })}>Hủy</LinkButton></div>
        </Card>
      </>
    );
  }

  const q = new URLSearchParams(); for (const k of ['lop', 'an_da_qua', 'paged']) if (searchParams[k]) q.set(k, searchParams[k]!);
  // Văn phòng mở trang là thấy ngay buổi của hôm nay; "Mọi ngày" xem cả danh sách.
  const homNay = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), mai = new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10), homQua = new Date(Date.now() - 17 * 3600e3).toISOString().slice(0, 10);
  const ngay = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.ngay ?? '') ? searchParams.ngay! : searchParams.ngay === 'tat-ca' || !isOffice(me) ? 'tat-ca' : homNay, mot = ngay !== 'tat-ca';
  if (mot) { q.set('ngay', ngay); q.delete('an_da_qua'); }
  const r = await api<Table>(`/attendance/table${q.size ? `?${q}` : ''}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, pages = Math.ceil(d.total / d.limit);
  return (
    <>
      <PageHeader me={me} slug="lich-hoc" title="Điểm danh" pending={shell.pending} actions={<LinkButton primary href={adminUrl('lich-hoc', { action: 'them' })}>+ Thêm buổi học</LinkButton>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([['Hôm qua', homQua], ['Hôm nay', homNay], ['Ngày mai', mai], ['Mọi ngày', 'tat-ca']] as const).map(([l, v]) => <LinkButton key={v} primary={ngay === v} href={adminUrl('lich-hoc', { bang: 1, lop: d.lop || undefined, ngay: v })}>{l}</LinkButton>)}
        <form method="get" className="flex items-center gap-2"><input type="hidden" name="bang" value="1" />{d.lop ? <input type="hidden" name="lop" value={d.lop} /> : null}
          <input type="date" name="ngay" defaultValue={mot ? ngay : ''} aria-label="Chọn ngày khác" className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm" /><button type="submit" className="min-h-[40px] rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold hover:border-brand hover:text-brand">Xem ngày này</button></form>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <form method="get" className="flex items-center gap-2"><input type="hidden" name="bang" value="1" /><input type="hidden" name="ngay" value={ngay} />{d.hide ? <input type="hidden" name="an_da_qua" value="1" /> : null}
          <select name="lop" defaultValue={String(d.lop)} aria-label="Lớp" className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"><option value="0">Tất cả lớp</option>{d.classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
          <button type="submit" className="min-h-[40px] rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold hover:border-brand hover:text-brand">Lọc</button></form>
        {mot ? null : <LinkButton href={adminUrl('lich-hoc', { bang: 1, lop: d.lop, ngay, an_da_qua: d.hide ? 0 : 1 })}>{d.hide ? 'Hiện khung giờ đã qua' : 'Ẩn khung giờ đã qua'}</LinkButton>}
        <span className="text-sm text-slate-500 sm:ml-auto">{numberFormat(d.total)} buổi học</span>
      </div>
      <DataTable empty={mot ? `Ngày ${dmy(ngay)} không có buổi học nào.` : 'Chưa có buổi học nào.'} head={['Ngày', 'Giờ', 'Lớp', 'Loại', 'Nội dung', '']}
        rows={d.rows.map((s) => [s.date ? dmy(s.date) : '—', `${s.start}–${s.end}`, s.className || '—', <Tag key="t" tone={s.type === 'Thi' ? 'bad' : s.type === 'Thực hành' ? 'ok' : 'info'}>{s.type}</Tag>, s.content,
          <div key="a" className="flex flex-wrap gap-1.5">
            {d.canSendZalo && s.noPush ? <ConfirmForm action={sendZaloOaAction} fields={{ id: s.id }} label={`Gửi Zalo (${s.noPush})`} variant="secondary" confirm={`Gửi lịch buổi này qua Zalo trung tâm cho ${s.noPush} người chưa bật thông báo đẩy?\n\nHệ thống thường đã tự báo lịch. Chỉ gửi khi cần báo thêm.`} /> : null}
            <LinkButton href={adminUrl('lich-nghiep-vu', { session_id: s.id })}>Điểm danh</LinkButton><LinkButton href={adminUrl('lich-hoc', { action: 'sua', id: s.id })}>Sửa</LinkButton><LinkButton href={adminUrl('lich-ca-nhan', { event: s.id })}>Xem trên lịch</LinkButton>
          </div>])} />
      {pages > 1 ? <nav aria-label="Phân trang" className="mt-4 flex flex-wrap justify-center gap-1.5">{Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Link key={n} href={adminUrl('lich-hoc', { bang: 1, lop: d.lop, an_da_qua: d.hide ? 1 : 0, ngay, paged: n })} className="grid min-h-[34px] min-w-[34px] place-items-center rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800 hover:border-brand">{n}</Link>)}</nav> : null}
    </>
  );
}
