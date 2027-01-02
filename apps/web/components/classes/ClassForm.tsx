'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { TinKhaiGiang } from './TinKhaiGiang';
import { saveClassAction } from '@/app/admin/(shell)/lop-hoc/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';
import type { ClassCandidate, ClassFormData, CurriculumRow } from '@/types/class';

const UNITS: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
const n2 = (v: unknown) => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',');
const amount = (r: CurriculumRow) => r.loai === 'san_tho' && r.bat_buoc && r.toi_da ? `${n2(r.so_luong)} ${UNITS[r.don_vi] ?? r.don_vi} bắt buộc, tối đa ${n2(r.toi_da)}` : n2(r.so_luong) + (r.toi_da ? `–${n2(r.toi_da)}` : '') + ` ${UNITS[r.don_vi] ?? r.don_vi}` + (r.gio_kem ? ` · ${n2(r.gio_kem)} giờ` : '');
const select = 'min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring/30';
const label = 'mb-1.5 block text-[13px] font-bold text-slate-700';
const STEP = 10;

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : 'Lưu lớp học'}</Button>;
}

function Curriculum({ rows }: { rows: CurriculumRow[] | null }) {
  if (!rows) return <p className="m-0 text-sm text-slate-500">Chọn khóa học để xem nội dung phải học.</p>;
  if (!rows.length) return <p className="m-0 text-sm text-slate-500">Khóa này chưa cấu hình nội dung học. Hãy vào Khóa học → tab Nội dung học để thêm.</p>;
  return (
    <ul className="m-0 grid list-none gap-1 p-0 text-sm">
      {rows.map((r, i) => <li key={i} className="flex justify-between gap-3 border-t border-slate-100 py-1.5 first:border-t-0"><span>{r.ten}{r.ap_dung_tu?.length ? <small className="text-slate-500"> (từ hạng {r.ap_dung_tu.join(", ")})</small> : null}</span><span className="whitespace-nowrap text-right"><b className="tabular-nums">{amount(r)}</b> · {r.bat_buoc ? "Bắt buộc" : "Không bắt buộc"}</span></li>)}
    </ul>
  );
}

/** Biểu mẫu thêm/sửa lớp: khóa học, giáo viên, nội dung học theo khóa, xếp/gỡ học viên. Sắp lịch chỉ xếp/gỡ học viên. */
export function ClassForm({ data }: { data: ClassFormData }) {
  const id = data.id ?? 0, v = data.values, only = data.studentsOnly;
  const [state, action] = useFormState<FormState, FormData>(saveClassAction.bind(null, id), {});
  const [courseId, setCourseId] = useState(String(v.courseId || ''));
  const [name, setName] = useState(v.name), [start, setStart] = useState(v.start), [dirty, setDirty] = useState(!!v.name);
  const course = data.courses.find((k) => String(k.id) === courseId), license = course?.license ?? v.license;

  // Gợi ý tên lớp theo tháng khai giảng: K<n>-MM-YY (chỉ khi thêm mới và chưa gõ tên)
  const suggest = (date: string) => {
    if (id || dirty || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const yy = date.slice(2, 4), mm = date.slice(5, 7); let n = 1;
    for (const x of data.classNames) { const m = x.toUpperCase().split('-'); if (m.length === 3 && m[0][0] === 'K' && m[1] === mm && m[2] === yy) n = Math.max(n, (parseInt(m[0].slice(1), 10) || 0) + 1); }
    setName(`K${n}-${mm}-${yy}`);
  };

  useEffect(() => suggest(start), []); // eslint-disable-line react-hooks/exhaustive-deps

  const [truong, setTruong] = useState(String(data.khoa.truongId || ''));
  const [sua, setSua] = useState(false);   // có thay đổi chưa lưu: nhắc lưu trước khi gửi tin
  return (
    <>
    <Card>
      <h2 className="mb-4 mt-0 text-lg font-bold text-slate-800">{id ? 'Sửa lớp học' : 'Thêm lớp học'}{id && data.canAssign && data.tinKhaiGiangBat ? <a href="#tin-khai-giang" className="ml-3 text-sm font-semibold text-brand underline">Tới phần gửi tin khai giảng</a> : null}</h2>
      {state?.error ? <Alert>{state?.error}</Alert> : null}
      {only ? <p className="mb-3 mt-0 text-[13px] text-slate-500">Bạn sửa được thông tin khóa (trường, ngày học, ngày thi) và xếp hoặc gỡ học viên. Tên lớp, khóa học, giáo viên do quản trị viên sửa.</p> : null}
      <form action={action} onChange={(e) => { const t = e.target as unknown as HTMLInputElement; if (t.name || t.type === 'checkbox') setSua(true); }}>
        <div className={data.canAssign ? 'grid items-start gap-7 min-[1000px]:grid-cols-2' : 'max-w-[760px]'}>
          <div className="min-w-0">
          <fieldset disabled={only} className="m-0 min-w-0 border-0 p-0">
            <div className="mb-4">
              <label htmlFor="course_id" className={label}>Khóa học *</label>
              <select id="course_id" name="course_id" value={courseId} onChange={(e) => setCourseId(e.target.value)} className={select}>
                <option value="">— Chọn khóa —</option>{data.courses.map((k) => <option key={k.id} value={k.id}>{k.title}</option>)}
              </select>
              <p className="mb-0 mt-1 text-xs text-slate-500">Hạng đào tạo và nội dung phải học của lớp lấy theo khóa này.</p>
            </div>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <Field label="Tên lớp *" name="ten_lop" value={name} required placeholder="Tự đặt theo tháng khai giảng" onChange={(e) => { setName(e.target.value); setDirty(true); }} />
              <Field label="Ngày khai giảng *" type="date" name="ngay_khai_giang" value={start} required onChange={(e) => { setStart(e.target.value); suggest(e.target.value); }} />
            </div>
            <TeacherPicker data={data} license={license} start={start} />
          </fieldset>
            <details className="my-4 rounded-[10px] border border-slate-200 bg-slate-50 px-4" open>
              <summary className="cursor-pointer py-3.5 font-bold text-brand">Ngày học, ngày thi và trường của khóa</summary>
              <p className="mb-3 mt-0 text-xs text-slate-500">Học viên nhận link học online 120 giờ theo trường của khóa; khóa chưa chọn thì theo trường trong hồ sơ. Mỗi người nhận một lần, khoảng 8h05 sáng kế tiếp, khi loại tin &quot;Link học online&quot; đang bật. Đọc dòng thông báo sau khi lưu để biết bao nhiêu người sẽ nhận.{data.tinKhaiGiangBat ? ' Các ngày bên dưới được ghi vào tin khai giảng.' : ''}</p>
              <div className="mb-4"><label htmlFor="khoa_truong_id" className={label}>Trường đào tạo của khóa</label>
                <select id="khoa_truong_id" name="khoa_truong_id" value={truong} onChange={(e) => setTruong(e.target.value)} aria-describedby="khoa-truong-nhac" className={select}>
                  <option value="">Theo trường của từng hồ sơ</option>{data.truongs.map((t) => <option key={t.id} value={t.id}>{t.name}{t.coLink ? '' : ' (chưa có link)'}</option>)}
                </select>
                <p id="khoa-truong-nhac" className="mb-0 mt-1.5 text-[13px] font-semibold text-amber-700">{!truong ? 'Học viên nào chưa chọn trường trong hồ sơ thì chưa được gửi link học online.' : data.truongs.some((t) => String(t.id) === truong && !t.coLink) ? 'Trường này chưa có link: hệ thống dùng trường trong hồ sơ, hồ sơ chưa chọn thì chưa gửi link.' : null}</p></div>
              <div className="grid gap-x-4 sm:grid-cols-2">
                <Field label="Học lý thuyết online từ" type="date" name="khoa_lt_online" defaultValue={data.khoa.ltOnline} />
                <Field label="Bắt đầu chạy DAT từ" type="date" name="khoa_dat_tu" defaultValue={data.khoa.datTu} />
                <p className="mb-4 mt-0 text-xs text-slate-500 sm:col-span-2">Nhập ngày học lý thuyết online thì học viên trong lớp không nhận tin mời đăng ký lý thuyết nữa. Nhập ngày chạy DAT thì chưa tới ngày đó hệ thống chưa mời đăng ký DAT. Không chắc thì để trống.</p>
                <Field label="Dự kiến thi tốt nghiệp" type="date" name="khoa_thi_tn" defaultValue={data.khoa.thiTn} />
                <Field label="Dự kiến thi sát hạch" type="date" name="khoa_thi_sh" defaultValue={data.khoa.thiSh} />
              </div>
              <Field label="Chưa có ngày thi thì chọn tháng" type="month" name="khoa_thi_thang" defaultValue={data.khoa.thiThang} />
              <Field label={data.tinKhaiGiangBat ? 'Ghi chú gửi kèm tin (không bắt buộc)' : 'Ghi chú của khóa (không bắt buộc)'} name="khoa_ghi_chu" defaultValue={data.khoa.ghiChu} maxLength={300} placeholder="Ví dụ: Mang theo CCCD khi đi thi" />
            </details>
          <fieldset disabled={only} className="m-0 min-w-0 border-0 p-0">
            <details className="my-4 rounded-[10px] border border-slate-200 bg-slate-50 px-4" open={!id}>
              <summary className="cursor-pointer py-3.5 font-bold text-brand">Thông tin thêm của lớp</summary>
              <div className="grid gap-x-4 sm:grid-cols-2">
                <Field label="Hạng đào tạo" value={license} readOnly placeholder="Tự lấy theo khóa học" />
                <Field label="Sĩ số tối đa" type="number" name="si_so_toi_da" defaultValue={v.capacity || 30} />
                <Field label="Ngày kết thúc (dự kiến)" type="date" name="ngay_ket_thuc" defaultValue={v.end} />
                <Field label="Sân tập / Bãi sát hạch" name="san_tap" defaultValue={v.location} />
              </div>
              <div className="mb-4"><label htmlFor="trang_thai" className={label}>Trạng thái</label><select id="trang_thai" name="trang_thai" defaultValue={v.status || 'Đang mở'} className={select}>{['Đang mở', 'Đã kết thúc'].map((t) => <option key={t}>{t}</option>)}</select></div>
              <div className="mb-4"><span className={label}>Các phần sát hạch của chương trình</span><div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{data.examParts.map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="exam_parts[]" value={k} defaultChecked={v.parts.includes(k)} className="size-4 accent-brand" />{l}</label>)}</div></div>
              <div className="mb-4 rounded-lg border border-slate-200 bg-white p-3.5">
                <h3 className="mb-2 mt-0 text-sm font-bold text-slate-800">Nội dung phải học (theo khóa học)</h3>
                <Curriculum rows={course ? course.curriculum : null} />
                {['gio_lt', 'gio_th', 'gio_mp', 'km_th'].map((k) => <input key={k} type="hidden" name={k} value={Number(v.req[k]) || 0} />)}
                <p className="mb-0 mt-2 text-xs text-slate-500">Muốn thay đổi nội dung, sửa ở Khóa học → tab Nội dung học. Mỗi học viên được chốt danh sách này khi đăng ký.</p>
              </div>
            </details>
          </fieldset>
          </div>
          {data.canAssign ? <div className="min-w-0"><StudentAssigner data={data} license={license} courseId={Number(courseId) || 0} classId={id} />{id ? <ImportList classId={id} /> : null}</div> : null}
        </div>
        <div className="mt-5 flex flex-wrap gap-2.5"><Submit /><LinkButton href={adminUrl('lop-hoc')}>Hủy</LinkButton></div>
      </form>
    </Card>
    {id && data.canAssign && data.tinKhaiGiangBat ? <TinKhaiGiang classId={id} chuaLuu={sua} /> : null}
    </>
  );
}

function TeacherPicker({ data, license, start }: { data: ClassFormData; license: string; start: string }) {
  const initial = useMemo(() => new Set([...data.selected.lt, ...data.selected.th]), [data]);
  const [picked, setPicked] = useState<Set<number>>(initial), [q, setQ] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const [def, setDef] = useState(Number(data.defaults.th) || Number(data.defaults.lt) || 0);
  const toggle = (tid: number) => setPicked((p) => { const n = new Set(p); n.has(tid) ? n.delete(tid) : n.add(tid); return n; });
  const all = async () => {
    setBusy(true); setNote('');
    try {
      const r = await fetch(`/api/class-form/eligible-teachers?kind=th&license=${encodeURIComponent(license)}&date=${encodeURIComponent(start)}`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('x');
      const d: { eligible: number[]; skipped: { name: string; reasons: string[] }[] } = await r.json();
      setPicked(new Set(d.eligible));
      if (d.skipped.length) setNote(`Đã bỏ qua ${d.skipped.length} giáo viên không còn làm việc: ${d.skipped.map((x) => `${x.name} (${x.reasons.join(' ').replace(/[.]$/, '')})`).join('; ')}.`);
    } catch { setNote('Không lấy được danh sách giáo viên phù hợp. Hãy thử lại.'); } finally { setBusy(false); }
  };
  const shown = data.teachers.filter((t) => t.fullName.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="mb-4">
      <span className={label}>Giáo viên của lớp (có thể nhiều người)</span>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm giáo viên…" aria-label="Tìm giáo viên" className="min-h-[36px] w-48 rounded-lg border border-slate-300 px-3 text-sm" />
        <Button size="sm" variant="secondary" disabled={busy} onClick={all}>Chọn tất cả giáo viên phù hợp</Button>
        <Button size="sm" variant="secondary" onClick={() => { setPicked(new Set()); setNote(''); }}>Bỏ chọn</Button>
        <span className="text-[13px] text-slate-500" aria-live="polite">Đã chọn {picked.size} / {data.teachers.length}</span>
      </div>
      {note ? <p role="status" className="mb-1.5 mt-0 text-[13px] text-amber-800">{note}</p> : null}
      <div className="max-h-[220px] overflow-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1">
        {shown.map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-2.5 border-b border-slate-100 py-1.5 last:border-b-0">
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="gv_th_ids[]" value={t.id} checked={picked.has(t.id)} onChange={() => toggle(t.id)} className="size-4 accent-brand" />{t.fullName}</label>
            <label className="flex items-center gap-1.5 text-xs text-slate-500"><input type="radio" name="gv_th_id" value={t.id} checked={def === t.id} onChange={() => setDef(t.id)} className="accent-brand" />mặc định</label>
          </div>
        ))}
        {!data.teachers.length ? <p className="my-2 text-sm text-slate-500">Chưa có giáo viên.</p> : null}
      </div>
      <p className="mb-0 mt-1 text-xs text-slate-500">Tick để gắn giáo viên vào lớp (thấy lớp và được xếp buổi). Không bắt buộc giáo viên nào cũng phải dạy: mỗi buổi học vẫn chọn giáo viên riêng. “Mặc định” là người tự điền khi xếp buổi.</p>
    </div>
  );
}

function StudentAssigner({ data, license, courseId, classId }: { data: ClassFormData; license: string; courseId: number; classId: number }) {
  const [over, setOver] = useState<Record<number, { nhan: string[]; uuTien: boolean }>>({});
  const tags = (s: ClassCandidate) => over[s.id] ?? { nhan: s.nhan, uuTien: s.uuTien };
  const editTags = async (s: ClassCandidate) => {
    const cur = tags(s), v = window.prompt(`Nhãn của ${s.name} (cách nhau dấu phẩy, ví dụ TD, VT, COL). Thêm chữ "ưu tiên" để đánh dấu ưu tiên:`, [...(cur.uuTien ? ['ưu tiên'] : []), ...cur.nhan].join(', '));
    if (v === null) return;
    const parts = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean), uu = parts.some((x) => /^(ưu tiên|uu tien)$/i.test(x));
    const r = await fetch(`/api/class-form/${classId}/nhan-hoc-vien`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ studentId: s.id, nhan: parts.filter((x) => !/^(ưu tiên|uu tien)$/i.test(x)).join(','), uuTien: uu }) });
    if (r.ok) { const j = await r.json(); setOver((o) => ({ ...o, [s.id]: { nhan: j.nhan, uuTien: j.uuTien } })); } else window.alert('Chưa lưu được nhãn. Hãy thử lại.');
  };
  const [picked, setPicked] = useState<Set<number>>(new Set()), [removed, setRemoved] = useState<Set<number>>(new Set());
  const [branch, setBranch] = useState('all'), [owner, setOwner] = useState(data.defaultOwner ? String(data.defaultOwner) : 'all'), [q, setQ] = useState(''), [limit, setLimit] = useState(STEP);
  const bnames = useMemo(() => new Map(data.branchOptions.map((b) => [b.id, b.name])), [data]);
  const matching = useMemo(() => {
    if (!license) return [] as ClassCandidate[];
    const t = q.trim().toLowerCase();
    return data.candidates.filter((s) => {
      const ok = s.inClass || (s.license === license && (!s.course || s.course === courseId) && (branch === 'all' || s.branch === Number(branch)));
      if (!ok) return false;
      if (!s.inClass && owner !== 'all' && (owner === 'none' ? !!s.owner : s.owner !== Number(owner))) return false;
      return !t || s.name.toLowerCase().includes(t) || s.phone.toLowerCase().includes(t) || s.cccd.toLowerCase().includes(t);
    });
  }, [data.candidates, license, courseId, branch, owner, q]);
  const flip = (set: Set<number>, sid: number) => { const n = new Set(set); n.has(sid) ? n.delete(sid) : n.add(sid); return n; };
  const shown = matching.slice(0, limit), addable = matching.filter((s) => !s.inClass);
  const sel = 'min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
  return (
    <div className="min-w-0">
      <span className={label}>Xếp học viên vào lớp (không bắt buộc)</span>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <select value={branch} onChange={(e) => { setBranch(e.target.value); setLimit(STEP); }} aria-label="Lọc theo chi nhánh" className={sel}><option value="all">Tất cả chi nhánh</option>{data.branchOptions.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <select value={owner} onChange={(e) => { setOwner(e.target.value); setLimit(STEP); }} aria-label="Lọc theo người sắp lịch phụ trách" className={sel}><option value="all">Tất cả người sắp lịch</option>{data.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}<option value="none">Chưa phân công</option></select>
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(STEP); }} placeholder="Tìm tên, SĐT, CCCD…" aria-label="Tìm học viên" className="min-h-[36px] w-44 rounded-lg border border-slate-300 px-3 text-sm" />
      </div>
      <div className="max-h-[520px] overflow-auto rounded-lg border border-slate-200 bg-white p-2">
        {!license ? <p className="m-1 text-sm text-slate-500">Chọn khóa học để xem học viên phù hợp.</p> : !matching.length ? <p className="m-1 text-sm text-slate-500">Không có học viên phù hợp (cùng hạng, cùng khóa, chưa có lớp{owner !== 'all' || branch !== 'all' ? ', theo bộ lọc đang chọn. Thử chọn "Tất cả"' : ''}).</p> : shown.map((s) => (
          <label key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-sm">
            <input type="checkbox" className="size-4 accent-brand" disabled={s.locked} title={s.locked ? 'Đã có điểm danh trong lớp, không gỡ được' : undefined}
              checked={s.inClass ? s.locked || !removed.has(s.id) : picked.has(s.id)}
              onChange={() => (s.inClass ? setRemoved((r) => flip(r, s.id)) : setPicked((p) => flip(p, s.id)))} />
            <strong>{s.name}</strong>
            {s.phone ? <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600" title="Số điện thoại">{s.phone}</span> : null}
            {s.cccd ? <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600" title="Số CCCD">{s.cccd}</span> : null}
            {bnames.get(s.branch) ? <span className="rounded bg-blue-50 px-1.5 text-xs text-blue-800" title="Chi nhánh">{bnames.get(s.branch)}</span> : null}
            {tags(s).uuTien ? <span className="rounded bg-amber-100 px-1.5 text-xs font-bold text-amber-800">Ưu tiên</span> : null}
            {tags(s).nhan.map((t) => <span key={t} className="rounded bg-violet-50 px-1.5 text-xs text-violet-800">{t}</span>)}
            {s.inClass && classId ? <button type="button" onClick={() => editTags(s)} className="text-xs text-brand underline">Nhãn</button> : null}
            {s.inClass ? <em className="text-xs text-slate-500">{s.locked ? '(đã trong lớp, đã có điểm danh nên không gỡ được)' : '(đang trong lớp, bỏ tick rồi Lưu để gỡ)'}</em> : null}
          </label>
        ))}
      </div>
      {[...picked].filter((x) => matching.some((s) => s.id === x)).map((x) => <input key={x} type="hidden" name="hoc_vien_ids[]" value={x} />)}
      {[...removed].map((x) => <input key={x} type="hidden" name="go_hoc_vien_ids[]" value={x} />)}
      <div className="mt-2 flex flex-wrap items-center gap-2.5 text-[13px] text-slate-500">
        <Button size="sm" variant="secondary" onClick={() => setPicked(new Set(addable.map((s) => s.id)))}>Chọn tất cả ({addable.length})</Button>
        <Button size="sm" variant="secondary" onClick={() => setPicked(new Set())}>Bỏ chọn</Button>
        <span aria-live="polite">Đã chọn {picked.size}{removed.size ? ` · Sẽ gỡ ${removed.size}` : ''}</span>
        {matching.length ? <span>Đang hiện {shown.length} / {matching.length}</span> : null}
        {shown.length < matching.length ? <Button size="sm" variant="secondary" onClick={() => setLimit((l) => l + STEP)}>Tải thêm {STEP} học viên</Button> : null}
      </div>
      <p className="mb-0 mt-1.5 text-xs text-slate-500">Chỉ hiện học viên cùng hạng, cùng khóa (hoặc chưa chọn khóa) và chưa có lớp. Chi nhánh và người sắp lịch chỉ để lọc cho dễ tìm.</p>
    </div>
  );
}

const TRANG_THAI: Record<string, [string, string]> = {
  xep_moi: ['Sẽ xếp vào lớp', 'text-green-700'], da_trong_lop: ['Đã trong lớp', 'text-slate-600'], khong_thay: ['Không tìm thấy hồ sơ', 'text-red-700'], nhieu: ['Trùng nhiều hồ sơ', 'text-red-700'],
  lop_khac: ['Đang ở lớp khác', 'text-red-700'], sai_hang: ['Khác hạng của lớp', 'text-red-700'], sai_khoa_hoc: ['Khác khóa học của lớp', 'text-red-700'], trung: ['Trùng dòng khác', 'text-amber-700'],
};
interface NhapKetQua { items: { dong: number; ten: string; trangThai: string; hoSo: string; uuTien: boolean; nhan: string[] }[]; tongKet: { xepMoi: number; daTrongLop: number; khongXep: number }; applied: boolean; message: string }

/** Dán danh sách từ Excel / Google Sheet: khớp hồ sơ (CCCD, SĐT, họ tên + ngày sinh), xem trước rồi xếp cả nhóm vào lớp, ghi nhãn và ưu tiên. */
function ImportList({ classId }: { classId: number }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [res, setRes] = useState<NhapKetQua | null>(null), [err, setErr] = useState('');
  const run = async (apply: boolean) => {
    setBusy(true); setErr('');
    try {
      const r = await fetch(`/api/class-form/${classId}/nhap-danh-sach`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, apply }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j?.message || 'Chưa thực hiện được. Hãy kiểm tra lại nội dung dán.'); setRes(null); } else setRes(j);
    } catch { setErr('Không kết nối được máy chủ. Hãy thử lại.'); } finally { setBusy(false); }
  };
  return (
    <details className="mt-5 rounded-[10px] border border-slate-200 bg-slate-50 px-4">
      <summary className="cursor-pointer py-3.5 font-bold text-brand">Nhập danh sách học viên từ Excel</summary>
      <p className="mb-2 mt-0 text-xs text-slate-500">Copy các dòng trong Excel / Google Sheet (cột họ tên, ngày sinh; cột ghi chú như TD, VT, BT, COL, LẬP; chữ "ưu tiên" thì đánh dấu ưu tiên) rồi dán vào đây. Hệ thống khớp với hồ sơ có sẵn theo CCCD, SĐT, hoặc họ tên + ngày sinh. Bấm Kiểm tra để xem trước, chưa ghi gì.</p>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setRes(null); }} rows={8} placeholder={'1\tBùi Thanh Sương\t11/11/1997\tTD\n2\tLý Minh Phát\t22/11/2006\tTD\tưu tiên'} aria-label="Danh sách học viên dán từ Excel" className="w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-[13px]" />
      <div className="my-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy || !text.trim()} onClick={() => run(false)}>Kiểm tra</Button>
        <Button size="sm" disabled={busy || !res || res.applied || !res.items.length} onClick={() => run(true)}>{res && !res.applied ? `Xếp ${res.tongKet.xepMoi} học viên vào lớp` : 'Xếp vào lớp'}</Button>
        {res?.applied ? <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>Tải lại danh sách lớp</Button> : null}
      </div>
      {err ? <p role="alert" className="my-1 text-[13px] text-red-700">{err}</p> : null}
      {res ? (
        <div className="pb-3">
          <p role="status" className="my-1 text-[13px] font-bold text-slate-700">{res.message}</p>
          <div className="max-h-[320px] overflow-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-[13px]"><thead className="sticky top-0 bg-slate-100"><tr><th className="px-2 py-1">Dòng</th><th className="px-2 py-1">Họ tên trong danh sách</th><th className="px-2 py-1">Kết quả</th><th className="px-2 py-1">Nhãn</th></tr></thead>
              <tbody>{res.items.map((x) => { const [t, c] = TRANG_THAI[x.trangThai] ?? [x.trangThai, '']; return <tr key={x.dong} className="border-t border-slate-100"><td className="px-2 py-1">{x.dong}</td><td className="px-2 py-1">{x.ten}{x.hoSo && x.hoSo !== x.ten ? <small className="text-slate-500"> → {x.hoSo}</small> : null}</td><td className={`px-2 py-1 font-semibold ${c}`}>{t}</td><td className="px-2 py-1">{x.uuTien ? 'Ưu tiên ' : ''}{x.nhan.join(', ')}</td></tr>; })}</tbody></table>
          </div>
        </div>
      ) : null}
    </details>
  );
}
