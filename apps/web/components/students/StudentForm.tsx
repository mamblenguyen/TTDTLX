'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { DocIntake, type DocItem, type DocStatus } from '@/components/documents/DocIntake';
import { BizField } from '@/components/forms/BizForm';
import { BangLoi, Loi, LoiCtx, loiTrongForm, useLoiO } from '@/components/forms/LoiO';
import { askConfirm } from '@/components/ui/dialog';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { HocPhiMoi } from './HocPhiMoi';
import type { HoSoTrung } from '@/app/admin/(shell)/hoc-vien/actions';
import { Alert } from '@/components/ui/Alert';
import { AccountMessage } from './AccountMessage';
import { DocScanner } from './DocScanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { LICENSES, STUDENT_STATUS } from '@/lib/constants';
import { EXTRA_FEE_TYPES } from '@/lib/fees';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';
import { FeeSchedule, type FeeRow } from './FeeSchedule';

const NHAN: Record<string, string> = { ho_ten: 'Họ tên', sdt: 'Số điện thoại', cccd: 'Số CCCD', ngay_sinh: 'Ngày sinh', tinh_noi_o: 'Tỉnh nơi ở', hocphi_tong: 'Tổng học phí', da_dong_ui: 'Học viên đã đóng bao nhiêu', fee_deposit: 'Số tiền đã đóng', fee_deposit_date: 'Ngày đóng', han_con_lai: 'Hẹn đóng phần còn lại', fee_installments: 'Số đợt đóng', 'fee_amounts[]': 'Số tiền từng đợt', email: 'Thư điện tử', gks_ngay_cap: 'Ngày cấp giấy khám', gks_han: 'Hạn giấy khám', cccd_ngay_cap: 'Ngày cấp CCCD', don_ngay: 'Ngày nộp đơn', anh_ngay_chup: 'Ngày chụp ảnh', gplx_cu_ngay_cap: 'Ngày cấp bằng đang có', ban_khai_ngay: 'Ngày ký bản khai', xn_hoan_thanh_ngay: 'Ngày cấp xác nhận', nam_lai_xe_an_toan: 'Số năm lái xe an toàn', password: 'Mật khẩu' };
/** Báo hồ sơ đã có ngay dưới ô vừa nhập. */
function BaoTrung({ ds, chan, loai }: { ds: HoSoTrung[]; chan: boolean; loai: string }) {
  if (!ds.length) return null;
  return (
    <div role="status" className={`mt-1.5 rounded-lg p-2.5 text-[13px] ${chan ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-amber-900'}`}>
      <strong>{loai} này đã có trong {ds.length} hồ sơ.</strong> {chan ? 'Mở hồ sơ cũ, không tạo thêm.' : 'Nếu là người nhà dùng chung số thì cứ lưu tiếp.'}
      <ul className="m-0 mt-1 list-none p-0">{ds.map((x, i) => <li key={i}>{x.id ? <a href={adminUrl('hoc-vien', { action: 'xem', id: x.id })} target="_blank" rel="noopener" className="font-semibold underline">Mở hồ sơ {x.ten}</a> : x.ten}{[x.ma, x.hang ? `hạng ${x.hang}` : '', x.trang_thai].filter(Boolean).map((t) => ` · ${t}`).join('')}</li>)}</ul>
    </div>
  );
}

export interface FormDocRow { type: string; def: { label: string; group: string; scope: string; show: string; note: string }; required: string[]; status: DocStatus | null }
export interface StudentFormData {
  action: 'them' | 'sua'; id: number; revision: string; token: string; paid: number; values: Record<string, any>;
  docForm: { rows: FormDocRow[]; gksk: { required: string[]; status: DocStatus | null } };
  classes: { id: number; name: string }[]; courses: { id: number; title: string; licenseClass?: string; price?: number; salePrice?: number | null; status?: string }[];
  owners: { id: number; fullName: string }[]; isAdmin: boolean; theory?: { online?: { weekday: number; start: string }; offline?: { weekday: number; start: string } };
  branches: { id: number; name: string }[]; currentBranch: number; today: string; siteName: string;
  /** Văn phòng tỉnh (Cài đặt → Ghép rước DAT); ô Nơi đăng ký = Cần Thơ hoặc một văn phòng tỉnh. */
  vanPhong?: string[];
  /** Danh sách "Tỉnh nơi ở" (tỉnh điểm đến + "Tỉnh khác"). */
  tinhNoiO?: string[];
  /** Trường đào tạo (Cài đặt → Trường đào tạo): quyết định link học online 120 giờ gửi cho học viên. */
  schools?: { id: number; name: string; link: string }[];
}
const TWD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const UPGRADE = 'C,D1,D2,D,BE,C1E,CE,D1E,D2E,DE'.split(',');
const select = 'block min-h-[45px] w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px]';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
const Sec = ({ title, hint, children, id }: { title: string; hint?: string; children: React.ReactNode; id?: string }) => <section id={id} className="mb-5 scroll-mt-20"><h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">{title}</h2>{hint ? <p className="mb-3 mt-0 text-[13px] text-slate-500">{hint}</p> : null}{children}</section>;
/** Nhóm tùy chọn: đóng sẵn (mở sẵn khi đã có dữ liệu); ô bên trong vẫn được lưu. */
const Fold = ({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) => <details open={open} className="mb-5 rounded-xl border border-slate-200 bg-white px-4"><summary className="cursor-pointer py-3 text-base font-bold text-slate-800">{title}</summary><div className="pb-1">{children}</div></details>;
const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid items-start gap-x-5 sm:grid-cols-2">{children}</div>;
function Submit({ children }: { children: string }) { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : children}</Button>; }
function Sel({ name, label, options, value, blank, onChange, id }: { name: string; label: string; options: [string, string][]; value?: string; blank?: string; onChange?: (v: string) => void; id?: string }) {
  return <div className="mb-4"><label htmlFor={id ?? name} className={lab}>{label}</label><select id={id ?? name} name={name} {...(onChange ? { value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) } : { defaultValue: value ?? '' })} className={select}>{blank !== undefined ? <option value="">{blank}</option> : null}{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>;
}

/** Biểu mẫu thêm / sửa học viên: thông tin chính, học phí (lịch đóng, đóng trước, phí khác), giấy tờ theo hạng, nguồn, thông tin bổ sung, tài khoản. */
export function StudentForm({ data, action, kiemTrung }: { data: StudentFormData; action: (p: FormState, f: FormData) => Promise<FormState>; kiemTrung?: (b: { sdt?: string; cccd?: string; bo?: number }) => Promise<{ sdt: HoSoTrung[]; cccd: HoSoTrung[] }> }) {
  const [state, run] = useFormState<FormState, FormData>(action, {});
  const v = data.values, m = (k: string): any => v[k] ?? '', isNew = data.action === 'them', formRef = useRef<HTMLFormElement>(null), getForm = useCallback(() => formRef.current, []);
  const courseList = data.courses.filter((k) => k.licenseClass && k.status === 'publish');
  const curLic = String(m('hang_dang_ky')), curCourse = Number(m('course_id')) || 0;
  const firstSel = courseList.find((k) => (curCourse ? curCourse === k.id : curLic === k.licenseClass));
  const [courseKey, setCourseKey] = useState(firstSel ? String(firstSel.id) : curLic ? `lic:${curLic}` : '');
  const picked = courseList.find((k) => String(k.id) === courseKey), hang = picked?.licenseClass ?? (courseKey.startsWith('lic:') ? courseKey.slice(4) : '');
  const [total, setTotal] = useState(String(m('hocphi_tong') || 0)), [foreign, setForeign] = useState(String(m('quoc_tich')) === 'Nước ngoài');
  const [han, setHan] = useState(String(m('gks_han'))), [hanAuto, setHanAuto] = useState(false), [cap, setCap] = useState(String(m('gks_ngay_cap')));
  const [user, setUser] = useState(String(m('username'))), [pass, setPass] = useState(''), [showPass, setShowPass] = useState(false), [phone, setPhone] = useState(String(m('sdt'))), [userTouched, setUserTouched] = useState(false);
  const [extra, setExtra] = useState<{ id?: number; type?: string; amount?: string | number; due_date?: string; note?: string }[]>(() => { const e = m('extra_fees'); return Array.isArray(e) ? e : e && typeof e === 'object' ? Object.values(e) : []; });
  const gplxCu = String(m('gplx_cu_hang')) !== '';
  const [noiDk, setNoiDk] = useState(String(m('tinh'))), vanPhong = [...(data.vanPhong ?? []), ...(String(m('tinh')) && !(data.vanPhong ?? []).includes(String(m('tinh'))) ? [String(m('tinh'))] : [])];
  const thLabel = (k: 'online' | 'offline') => `${k === 'online' ? 'Học online' : 'Học trực tiếp'}${data.theory?.[k] ? ` (${TWD[data.theory[k]!.weekday]} ${data.theory[k]!.start})` : ''}`;
  const onCourse = (key: string) => { setCourseKey(key); const k = courseList.find((x) => String(x.id) === key), price = Number(k?.salePrice) || Number(k?.price) || 0; if (price > 0) setTotal(String(price)); };
  const onCap = (val: string) => { setCap(val); if (!val || (han && !hanAuto)) return; const p = val.split('-'); setHan(`${Number(p[0]) + 1}-${p[1]}-${p[1] === '02' && p[2] === '29' ? '28' : p[2]}`); setHanAuto(true); };
  const gen = () => { const chars = 'abcdefghjkmnpqrstuvwxyz23456789', rnd = new Uint32Array(8); crypto.getRandomValues(rnd); setPass(Array.from(rnd, (n) => chars[n % chars.length]).join('')); setShowPass(true); if (!user && phone) setUser(phone.replace(/\D+/g, '')); };
  const [tab, setTab] = useState<'main' | 'docs'>('main');   // Giấy tờ và nguồn tuyển sinh ở tab riêng (mọi ô vẫn nằm trong cùng một biểu mẫu nên không mất dữ liệu khi chuyển tab)
  useEffect(() => { if (window.location.hash === '#giay-to') setTab('docs'); }, []);
  const moThe = useCallback((el: HTMLElement) => setTab(el.closest('[data-tab="docs"]') ? 'docs' : 'main'), []);
  const L = useLoiO(getForm, state?.loi, moThe);
  const [cccd, setCccd] = useState(String(m('cccd'))), [trung, setTrung] = useState<{ sdt: HoSoTrung[]; cccd: HoSoTrung[] }>({ sdt: [], cccd: [] });
  useEffect(() => {   // báo trùng ngay khi nhập đủ số
    const s = phone.replace(/\D+/g, '').length >= 9 ? phone : '', c = /^\d{12}$/.test(cccd.trim()) ? cccd.trim() : '';
    if (!kiemTrung || (!s && !c)) { setTrung({ sdt: [], cccd: [] }); return; }
    let con = true; const t = setTimeout(() => { void kiemTrung({ sdt: s, cccd: c, bo: data.id }).then((r) => { if (con) setTrung(r); }).catch(() => undefined); }, 500);
    return () => { con = false; clearTimeout(t); };
  }, [phone, cccd, kiemTrung, data.id]);
  const hoiThieuSdt = useRef(false);
  const kiemTra = (e: React.FormEvent<HTMLFormElement>) => {   // báo hết lỗi một lần, bằng tiếng Việt, dưới từng ô
    const form = e.currentTarget, l = loiTrongForm(form), so = phone.replace(/[\s().-]+/g, ''), cc = cccd.replace(/\s+/g, '');
    if (so && !/^\+?[0-9]{9,15}$/.test(so)) l.sdt = 'Số điện thoại chưa đúng. Nhập từ 9 đến 15 chữ số.';
    if (cc && !/^[0-9]{12}$/.test(cc)) l.cccd = `CCCD phải đủ 12 chữ số (đang có ${cc.length} ký tự).`; else if (isNew && trung.cccd.length) l.cccd = 'CCCD này đã có hồ sơ. Mở hồ sơ cũ, không tạo thêm.';
    if (Object.keys(l).length) { e.preventDefault(); L.dat(l); return; }
    if (isNew && !so && !hoiThieuSdt.current) {
      e.preventDefault();
      void askConfirm('Chưa có số điện thoại.\n\nHồ sơ sẽ nằm ở "Mới tiếp nhận", học viên chưa có tài khoản và chưa nhận được tin Zalo cho tới khi nhập số.\n\nVẫn lưu?').then((ok) => { if (ok) { hoiThieuSdt.current = true; form.requestSubmit(); } else L.dat({ sdt: 'Nhập số điện thoại của học viên.' }); });
      return;
    }
    hoiThieuSdt.current = false;
  };

  const docItems = (rows: FormDocRow[]) => rows.map((r, i) => {
    const show = r.def.show === '*' ? '*' : [...new Set([...r.def.show.split(','), ...r.required])].join(',');
    const keep = r.type === 'Bản khai thời gian lái xe an toàn' && gplxCu;
    const visible = (show === '*' || show.split(',').includes(hang) || keep) && (r.def.scope === 'all' || (r.def.scope === 'foreign') === foreign);
    return { i, visible, item: { type: r.type, label: r.def.label, note: r.def.note, required: !!hang && r.required.includes(hang), status: r.status } as DocItem };
  });

  return (
    <Card>
      <h2 className="mb-1 mt-0 text-lg font-bold text-slate-800">{isNew ? 'Thêm học viên' : 'Sửa thông tin học viên'}</h2>
      <p className="mb-4 mt-0 text-[13px] text-slate-500">Điền các ô có dấu <strong className="text-red-600">*</strong> là lưu được. Giấy tờ và thông tin khác bổ sung sau. Nếu có ô chưa đúng, hệ thống chỉ rõ từng ô và giữ nguyên phần đã nhập.</p>
      {state?.error && !state.loi ? <Alert>{state.error}</Alert> : null}
      <BangLoi loi={L.loi} nhan={NHAN} toi={L.toi} />
      <LoiCtx.Provider value={L.loi}>
      <form ref={formRef} action={run} encType="multipart/form-data" noValidate onSubmit={kiemTra} onInput={L.sua} onChange={L.sua} className="max-w-[1100px] [&_[aria-invalid=true]]:border-red-500 [&_[aria-invalid=true]]:bg-red-50">
        {isNew ? <input type="hidden" name="operation_token" value={data.token} /> : null}{isNew ? <input type="hidden" name="quick" value="1" /> : null}<input type="hidden" name="revision" value={data.revision} />
        <input type="hidden" name="hang_dang_ky" value={hang} /><input type="hidden" name="course_id" value={picked ? picked.id : ''} />
        <div role="tablist" aria-label="Nhóm thông tin học viên" className="mb-4 flex gap-1 border-b border-slate-200">
          {([['main', 'Thông tin chính'], ['docs', 'Giấy tờ và thông tin bổ sung']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px rounded-t-lg border border-b-0 px-4 py-2 text-sm font-semibold ${tab === k ? 'border-slate-200 bg-white text-brand' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}
        </div>
        <div hidden={tab !== 'main'} data-tab="main">
        {!isNew ? (
        <section className="mb-5 rounded-[10px] border border-slate-200 bg-slate-50 p-4">
          <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Tài khoản đăng nhập học viên</h3>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Không bắt buộc. Khi thêm học viên mới, tên đăng nhập tự điền theo số điện thoại (sửa được; xoá trống nếu không muốn tạo tài khoản). Có tên đăng nhập mà bỏ trống mật khẩu thì hệ thống tự sinh mật khẩu 8 ký tự và chỉ hiện một lần sau khi lưu. Sau đó bấm “Soạn tin Zalo” để gửi tài khoản cho học viên.</p>
          <Grid>
            <div className="mb-4"><label htmlFor="username" className={lab}>Tên đăng nhập (VD: số điện thoại)</label><input id="username" name="username" autoComplete="off" value={user} onChange={(e) => { setUser(e.target.value); setUserTouched(true); }} className={select} /></div>
            <div className="mb-4"><label htmlFor="password" className={lab}>Mật khẩu {isNew ? '(tối thiểu 6 ký tự; để trống = tự sinh)' : '(để trống nếu giữ nguyên)'}</label>
              <div className="flex flex-col items-stretch gap-2 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <input id="password" name="password" type={showPass ? 'text' : 'password'} minLength={6} autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} className={`${select} pr-14`} />
                  <button type="button" onClick={() => setShowPass((v) => !v)} aria-pressed={showPass} aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute inset-y-0 right-1 my-1 rounded-md px-2 text-xs font-semibold text-brand hover:bg-brand-soft">{showPass ? 'Ẩn' : 'Hiện'}</button>
                </div>
                <Button variant="secondary" onClick={gen} className="min-h-[45px] shrink-0 whitespace-nowrap">Tạo mật khẩu</Button>
              </div>
            </div>
          </Grid>
          <AccountMessage site={data.siteName} user={user} pass={pass} phone={phone} getName={() => String(new FormData(formRef.current!).get('ho_ten') ?? '')} />
        </section>
        ) : <p className="mb-4 mt-0 rounded-lg bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-600">Tài khoản đăng nhập học viên được <strong>tự tạo theo số điện thoại</strong>, mật khẩu tự sinh và hiện một lần sau khi lưu. Không cần nhập gì thêm.</p>}
        <DocScanner getForm={getForm} />
        <h3 className="mb-3 mt-1 text-[15px] font-bold text-slate-800">Thông tin học viên</h3>
        <Grid>
          <BizField name="ho_ten" f={{ label: 'Họ tên', required: true, value: m('ho_ten') }} />
          <div className="mb-4"><label htmlFor="sdt" className={lab}>Số điện thoại</label><input id="sdt" name="sdt" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); if (isNew && !userTouched) setUser(e.target.value.replace(/\D+/g, '')); }} className={select} /><Loi ten="sdt" /><BaoTrung ds={trung.sdt} chan={false} loai="Số điện thoại" />{isNew && !phone ? <p className="m-0 mt-1 text-xs text-amber-800">Thiếu số điện thoại thì chưa cho vào học và chưa nhắn tin được.</p> : null}</div>
          <BizField name="ngay_sinh" f={{ label: 'Ngày sinh', type: 'date', value: m('ngay_sinh') }} />
          <div className="mb-4"><label htmlFor="cccd" className={lab}>Số CCCD{isNew && !foreign ? <span className="text-red-600"> *</span> : null}</label><input id="cccd" name="cccd" required={isNew && !foreign} maxLength={12} inputMode="numeric" value={cccd} onChange={(e) => setCccd(e.target.value)} className={select} /><Loi ten="cccd" /><BaoTrung ds={trung.cccd} chan={isNew} loai="CCCD" /></div>
          <div>
            <BizField name="dia_chi" f={{ label: 'Địa chỉ', value: m('dia_chi') }} />
            <div className="mb-4"><label htmlFor="tinh_noi_o" className={lab}>Tỉnh nơi ở{isNew ? <span className="text-red-600"> *</span> : null}</label>
              <select id="tinh_noi_o" name="tinh_noi_o" required={isNew} defaultValue={String(m('tinh_noi_o'))} className={select}>
                <option value="">{isNew ? '— Chọn tỉnh —' : `— Chưa xác nhận${m('tinh_noi_o_goi_y') ? ` (tạm dùng gợi ý: ${m('tinh_noi_o_goi_y')})` : ''} —`}</option>
                {[...(data.tinhNoiO ?? []), ...(m('tinh_noi_o') && !(data.tinhNoiO ?? []).includes(String(m('tinh_noi_o'))) ? [String(m('tinh_noi_o'))] : [])].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <p className="m-0 mt-1 text-xs text-slate-500">Buổi DAT của học viên có rước chạy về tỉnh này.</p><Loi ten="tinh_noi_o" /></div>
          </div>
          <div className="mb-4"><label htmlFor="tinh" className={lab}>Nơi đăng ký</label>
            <select id="tinh" name="tinh" value={noiDk} onChange={(e) => setNoiDk(e.target.value)} className={select}>
              <option value="">Cần Thơ (văn phòng chính)</option>
              {vanPhong.map((t) => <option key={t} value={t}>Văn phòng {t}{(data.vanPhong ?? []).includes(t) ? '' : ' (đang ghi trên hồ sơ)'}</option>)}
            </select>
            <p className="m-0 mt-1 text-xs text-slate-500">{noiDk ? 'Học DAT tại nơi đăng ký; trung tâm rước khi học sân thô, cảm ứng và đi thi.' : 'Rước khi học DAT (khi học viên xin qua Zalo); sân thô và cảm ứng học viên tự đi.'}</p></div>
          <div className="mb-4"><label htmlFor="ruoc" className={lab}>Rước</label>
            <select id="ruoc" name="ruoc" defaultValue={m('ruoc') || 'co'} className={select}><option value="co">Có rước (theo nơi đăng ký)</option><option value="khong">Không rước (học viên tự đi)</option></select>
            <p className="m-0 mt-1 text-xs text-slate-500">Không rước: không vào danh sách chờ rước, Zalo báo học viên không có rước.</p></div>
          {isNew ? null : <BizField name="vi_tri_don" f={{ label: 'Vị trí đón (học viên báo)', value: m('vi_tri_don') }} />}
        </Grid>
        <h3 className="mb-3 mt-1 text-[15px] font-bold text-slate-800">Đăng ký học</h3>
        <div className="grid items-start gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
          <Sel name="khoa_hoc_ui" id="khoa-hoc" label="Hạng đăng ký học" value={courseKey} onChange={onCourse} blank="— Chọn hạng —" options={[...courseList.map((k): [string, string] => [String(k.id), `${k.title} (${k.licenseClass})`]), ...(curLic && !courseList.some((k) => k.licenseClass === curLic) ? [[`lic:${curLic}`, `${curLic} (đang lưu trong hồ sơ)`] as [string, string]] : [])]} />
          <div className="mb-4"><label htmlFor="truong-id" className={lab}>Trường đào tạo</label>
            <select id="truong-id" name="truong_id" defaultValue={String(m('truong_id'))} className={select}>
              <option value="">— Chưa chọn (gửi link chung) —</option>
              {(data.schools ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              {m('truong_id') && !(data.schools ?? []).some((s) => String(s.id) === String(m('truong_id'))) ? <option value={String(m('truong_id'))}>Trường đã xóa (#{String(m('truong_id'))})</option> : null}
            </select>
            <p className="m-0 mt-1 text-xs text-slate-500">Quyết định link học online 120 giờ (treo giờ) gửi cho học viên. {m('truong_khoa') ? <b>Hiện đang gửi link của {String(m('truong_khoa'))} theo khóa của học viên; muốn đổi thì sửa ở trang Lớp học.</b> : 'Khóa của học viên đã chọn trường thì gửi link theo trường của khóa.'}</p></div>
          <Sel name="ly_thuyet_mode" label="Học lý thuyết (chờ duyệt)" value={String(m('ly_thuyet_mode') || (isNew ? 'online' : ''))} options={[['', '— Chưa chọn —'], ['offline', thLabel('offline')], ['online', thLabel('online')]]} />
          {data.branches.length > 1 ? <Sel name="chi_nhanh" label="Chi nhánh" value={String(Number(m('chi_nhanh')) || data.currentBranch)} options={data.branches.map((b) => [String(b.id), b.name])} /> : null}
          {data.isAdmin ? <Sel name="nguoi_phu_trach" label="Người phụ trách lịch học (Sắp lịch)" value={String(Number(m('nguoi_phu_trach')) || 0)} options={[['0', '— Chưa gán —'], ...data.owners.map((s): [string, string] => [String(s.id), s.fullName])]} /> : null}
          {!isNew ? <Sel name="kenh_nhan_tin" label="Kênh nhận thông báo" value={String(m('kenh_nhan_tin') || 'auto')} options={[['auto', 'Tự động (app nếu đã cài, không thì Zalo)'], ['zalo', 'Luôn báo qua Zalo'], ['app', 'Chỉ báo qua app']]} /> : null}
          {!isNew ? <Sel name="lop_id" label="Lớp học" value={String(Number(m('lop_id')) || '')} blank="— Chưa xếp lớp —" options={data.classes.map((k) => [String(k.id), k.name])} /> : null}
          {!isNew ? <Sel name="trang_thai" label="Trạng thái" value={String(m('trang_thai') || 'Mới tiếp nhận')} options={STUDENT_STATUS.map((t) => [t, t])} /> : null}
          {!isNew ? <div className="mb-4"><span className={lab}>Hồ sơ</span><input type="hidden" name="ho_so_du_f" value="1" /><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ho_so_du" value="1" defaultChecked={m('ho_so_du') === '1' || m('ho_so_du') === 1} className="size-4 accent-brand" />Hồ sơ đã đủ</label><p className="mb-0 mt-1 text-xs text-slate-500">Có thể chuyển thẳng sang Đang học (cần số điện thoại, hạng và tick Hồ sơ đã đủ). Lớp và giấy tờ bổ sung sau, không bắt buộc.</p></div> : null}
        </div>

        <Sec title="Học phí và khoản phí khác">
          <div className="grid items-start gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
            <div className="mb-4"><label htmlFor="hocphi" className={lab}>Tổng học phí (VNĐ)</label><MoneyInput id="hocphi" name="hocphi_tong" value={total} onValue={setTotal} /><Loi ten="hocphi_tong" /><p className="mb-0 mt-1 text-xs text-slate-500">Tự điền theo hạng đã chọn, có thể sửa.</p></div>
            {!isNew ? <div className="mb-4"><label className={lab}>Đã đóng (VNĐ)</label><input readOnly disabled value={data.paid.toLocaleString('vi-VN')} className={select} /><p className="mb-0 mt-1 text-xs text-slate-500">Tính tự động từ các phiếu thu đã lập ở mục <a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-phi')}>Học phí / Công nợ</a>, không sửa tay ở đây được.</p></div> : null}
          </div>
          {isNew ? <HocPhiMoi total={total} today={data.today} /> : null}
          <details className="mb-4 rounded-[10px] border border-slate-200 bg-slate-50 px-4" open={!isNew && (extra.length > 0 || Number(m('fee_deposit')) > 0 || (Array.isArray(m('fee_schedule')) && (m('fee_schedule') as unknown[]).length > 0))}><summary className="cursor-pointer py-3 font-bold text-brand">{isNew ? 'Khoản phí khác ngoài học phí (không bắt buộc)' : 'Lịch đóng học phí và khoản phí khác (kế toán, không bắt buộc)'}</summary>
          {isNew ? null : <FeeSchedule total={total} existing={(Array.isArray(m('fee_schedule')) ? m('fee_schedule') : []) as FeeRow[]} initialDeposit={String(m('fee_deposit'))} initialDepositDate={String(m('fee_deposit_date'))} />}
          <div className="rounded-lg border border-slate-200 p-4">
            <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Khoản phí khác (nếu có)</h3>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Chỉ thêm khoản chưa nằm trong tổng học phí, theo thỏa thuận thực tế. Thu tiền ở mục Học phí / Công nợ → Thu tiền, chọn đúng khoản phí khác. Khoản đã thu tiền cần đối soát trước khi sửa hoặc bỏ.</p>
            {extra.map((f, i) => (
              <div key={i} className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <input type="hidden" name={`extra_fees[${i}][id]`} value={Math.max(0, parseInt(String(f.id ?? 0), 10) || 0)} />
                <div className="grid gap-x-4 sm:grid-cols-3">
                  <div className="mb-2"><label className={lab}>Khoản phí<select required name={`extra_fees[${i}][type]`} defaultValue={f.type ?? ''} className={`${select} mt-1 font-normal`}><option value="">— Chọn khoản phí —</option>{Object.entries(EXTRA_FEE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
                  <div className="mb-2"><label className={lab}>Số tiền (VNĐ)<MoneyInput required min={1} max={999999999999} name={`extra_fees[${i}][amount]`} defaultValue={f.amount ?? ''} className={`${select} mt-1 font-normal`} /></label></div>
                  <div className="mb-2"><label className={lab}>Hạn đóng<input required type="date" name={`extra_fees[${i}][due_date]`} defaultValue={f.due_date ?? ''} className={`${select} mt-1 font-normal`} /></label></div>
                </div>
                <label className={lab}>Ghi chú / thỏa thuận<input name={`extra_fees[${i}][note]`} defaultValue={f.note ?? ''} className={`${select} mt-1 font-normal`} /></label>
                <Button size="sm" variant="danger" onClick={() => setExtra((e) => e.filter((_, j) => j !== i))}>Bỏ khoản phí</Button>
              </div>
            ))}
            {extra.length < 50 ? <Button size="sm" variant="secondary" onClick={() => setExtra((e) => [...e, {}])}>Thêm khoản phí</Button> : null}
          </div>
          </details>
        </Sec>

        <Fold title="Ghi chú chung (tùy chọn)" open={!!m('ghi_chu')}><BizField name="ghi_chu" f={{ label: 'Ghi chú', type: 'textarea', value: m('ghi_chu') }} /></Fold>
        </div>

        <div hidden={tab !== 'docs'} data-tab="docs">
        <details className="mb-5 rounded-[10px] border border-slate-200 bg-slate-50 px-4"><summary className="cursor-pointer py-3.5 font-bold text-brand">Thông tin định danh bổ sung (giới tính, ngày/nơi cấp CCCD…)</summary>
          <Grid><Sel name="gioi_tinh" label="Giới tính" value={String(m('gioi_tinh'))} blank="— Chọn —" options={['Nam', 'Nữ', 'Khác'].map((g) => [g, g])} /><BizField name="cccd_ngay_cap" f={{ label: 'Ngày cấp CCCD', type: 'date', value: m('cccd_ngay_cap') }} /></Grid>
          <BizField name="cccd_noi_cap" f={{ label: 'Nơi cấp CCCD', value: m('cccd_noi_cap') }} />
          <Grid><Sel name="quoc_tich" label="Quốc tịch" value={foreign ? 'Nước ngoài' : ''} onChange={(x) => setForeign(x === 'Nước ngoài')} options={[['', 'Việt Nam'], ['Nước ngoài', 'Người nước ngoài']]} />{foreign ? <BizField name="ho_chieu_so" f={{ label: 'Số hộ chiếu', value: m('ho_chieu_so') }} /> : null}</Grid>
          {foreign ? <Grid><BizField name="cu_tru_loai" f={{ label: 'Loại giấy tờ cư trú (Thẻ tạm trú / thẻ thường trú)', value: m('cu_tru_loai') }} /><BizField name="cu_tru_so" f={{ label: 'Số giấy tờ cư trú', value: m('cu_tru_so') }} /></Grid> : null}
        </details>

        <Sec id="giay-to" title="Giấy tờ" hint="Chọn giấy tờ đã nhận, bổ sung thông tin và bản scan khi có. CCCD cần đủ hai mặt. Cấu hình giấy tờ tại Cài đặt → Giấy tờ theo hạng.">
          <div className="grid gap-3">{docItems(data.docForm.rows).map((d) => <div key={d.item.type} hidden={!d.visible}><DocIntake docs={[d.item]} start={d.i} /></div>)}</div>
        </Sec>

        <Fold title="Nguồn tuyển sinh (tùy chọn)" open={!!m('source')}>
          <BizField name="source" f={{ label: 'Nguồn tuyển sinh', value: m('source') }} />
        </Fold>


        <details id="more-rare" className="mb-5 rounded-[10px] border border-slate-200 bg-slate-50 px-4" open={!!m('username')}><summary className="cursor-pointer py-3.5 font-bold text-brand">Thông tin bổ sung (ít dùng): mã hồ sơ, email, liên hệ khẩn cấp, pháp lý, GPLX, giấy khám sức khỏe, tài khoản đăng nhập</summary>
          <Grid><BizField name="ma_ho_so" f={{ label: 'Mã hồ sơ (tự sinh nếu để trống)', value: m('ma_ho_so') }} /><BizField name="email" f={{ label: 'Thư điện tử', value: m('email') }} /></Grid>
          <Grid><BizField name="emergency_name" f={{ label: 'Người liên hệ khẩn cấp', value: m('emergency_name') }} /><BizField name="emergency_phone" f={{ label: 'Điện thoại khẩn cấp', value: m('emergency_phone') }} /></Grid>
          <Grid><BizField name="don_ngay" f={{ label: 'Ngày nộp đơn đề nghị học', type: 'date', value: m('don_ngay') || (isNew ? data.today : '') }} />
            <Sel name="tuoc_gplx" label="Từng bị tước quyền sử dụng GPLX" value={String(m('tuoc_gplx') || (isNew ? 'khong' : ''))} options={[['', '— Chưa khai —'], ['khong', 'Không'], ['co', 'Có']]} /></Grid>
          <Grid><BizField name="anh_ngay_chup" f={{ label: 'Ngày chụp ảnh 3×4 (nếu biết)', type: 'date', value: m('anh_ngay_chup') }} /><BizField name="ban_khai_ngay" f={{ label: 'Ngày ký bản khai thời gian lái xe an toàn', type: 'date', value: m('ban_khai_ngay') }} /></Grid>
          <Grid><BizField name="xn_hoan_thanh_so" f={{ label: 'Số xác nhận hoàn thành khóa / chứng chỉ', value: m('xn_hoan_thanh_so') }} /><BizField name="xn_hoan_thanh_ngay" f={{ label: 'Ngày cấp xác nhận', type: 'date', value: m('xn_hoan_thanh_ngay') }} /></Grid>
          <Grid><BizField name="gplx_so" f={{ label: 'Số GPLX đã cấp', value: m('gplx_so') }} /><BizField name="gplx_ngay_cap" f={{ label: 'Ngày cấp GPLX', type: 'date', value: m('gplx_ngay_cap') }} /></Grid>
          {(UPGRADE.includes(hang) || gplxCu) ? (
            <div className="mb-4 rounded-lg border border-slate-200 bg-white p-4"><h3 className="mb-2 mt-0 text-[15px] font-bold">GPLX đang có (nâng hạng)</h3>
              <input type="hidden" name="gplx_cu_truc_tiep_f" value="1" /><label className="mb-1 flex items-start gap-2 text-sm"><input type="checkbox" name="gplx_cu_truc_tiep" value="1" defaultChecked={String(m('gplx_cu_truc_tiep')) === '1'} className="mt-0.5 size-4 accent-brand" />Đã nhận bản giấy GPLX trực tiếp, không nhập vào máy</label>
              <p className="mb-3 mt-0 text-xs text-slate-500">Tick khi đã nhận và đối chiếu bản giấy: hệ thống không bắt nhập hạng, số, ngày cấp, nơi cấp GPLX đang có. Nếu nhập thì cứ nhập để hệ thống kiểm tra thời gian lái xe an toàn.</p>
              <Grid><Sel name="gplx_cu_hang" label="Hạng GPLX đang có" value={String(m('gplx_cu_hang'))} blank="— Chưa có —" options={LICENSES.map((h) => [h, h])} /><BizField name="gplx_cu_so" f={{ label: 'Số GPLX', value: m('gplx_cu_so') }} /></Grid>
              <Grid><BizField name="gplx_cu_ngay_cap" f={{ label: 'Ngày cấp', type: 'date', value: m('gplx_cu_ngay_cap') }} /><BizField name="gplx_cu_noi_cap" f={{ label: 'Nơi cấp', value: m('gplx_cu_noi_cap') }} /></Grid>
              <BizField name="nam_lai_xe_an_toan" f={{ label: 'Số năm lái xe an toàn (theo bản khai, VD: 3)', value: m('nam_lai_xe_an_toan') }} />
            </div>
          ) : null}
          <div className="mb-4 rounded-lg border border-slate-200 bg-white p-4"><h3 className="mb-1 mt-0 text-[15px] font-bold">Giấy khám sức khỏe</h3><p className="mb-3 mt-0 text-xs text-slate-500">Bắt buộc khi dự sát hạch (không bắt buộc lúc nhận hồ sơ học). Hạn tự điền 12 tháng từ ngày cấp, có thể sửa.</p>
            <Grid><BizField name="gks_so" f={{ label: 'Số giấy', value: m('gks_so') }} /><BizField name="gks_co_so" f={{ label: 'Cơ sở y tế cấp', value: m('gks_co_so') }} /></Grid>
            <Grid>
              <div className="mb-4"><label htmlFor="gks-cap" className={lab}>Ngày cấp</label><input id="gks-cap" type="date" name="gks_ngay_cap" value={cap} onChange={(e) => onCap(e.target.value)} className={select} /><Loi ten="gks_ngay_cap" /></div>
              <div className="mb-4"><label htmlFor="gks-han" className={lab}>Hạn sử dụng</label><input id="gks-han" type="date" name="gks_han" value={han} onChange={(e) => { setHan(e.target.value); setHanAuto(false); }} className={select} /><Loi ten="gks_han" /></div>
            </Grid>
            <DocIntake docs={[{ type: 'Giấy khám sức khỏe', label: 'Giấy khám sức khỏe', note: 'Hồ sơ dự sát hạch.', required: !!hang && data.docForm.gksk.required.includes(hang), status: data.docForm.gksk.status }]} start={50} />
          </div>
        </details>

        <div className="mb-4"><BizField name="change_reason" f={{ label: 'Ghi chú thay đổi (không bắt buộc) — hệ thống vẫn lưu người đổi và thời điểm vào lịch sử hồ sơ', type: 'textarea' }} /></div>
        </div>

        <div className="flex flex-wrap gap-2"><Submit>Lưu</Submit><LinkButton href={adminUrl('hoc-vien')}>Hủy</LinkButton></div>
      </form>
      </LoiCtx.Provider>
    </Card>
  );
}
