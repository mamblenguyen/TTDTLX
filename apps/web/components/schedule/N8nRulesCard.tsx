'use client';

import { dmyHmVN } from '@/lib/format';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Rules { remindEveryDays: number; sanThoAfterTheoryDays: number; treoGioAfterSanThoDays: number; treoGioSauXongLyThuyetNgay: number; chiGuiTuNgay?: string; maxReminders: number; docWarnDays: number; noticeMaxAgeHours: number; nhacLichTruocNgay: number; hoiTkTreoGioDays: number; hoiLaiTkDays: number; treoGioSauLyThuyetNgay: number; boQuaNgay: number; giaZbs: number; kenhGui?: Record<string, string>; giaZbsLoai?: Record<string, number>; tuHuyDoi?: TuHuy; xacNhanLich?: XacNhan; loaiBat?: Record<string, boolean>; tkTreoGio?: Tk }
interface XacNhan { dangKy: boolean; doi: boolean; huy: boolean; webhook: string; webhookHoSoMoi: string; webhookKhoa: string; hoSoMoiTu: string; chaoGiuNgay: number | string; guiMatKhauKhaiGiang: boolean }
const XN0: XacNhan = { dangKy: true, doi: true, huy: true, webhook: '', webhookHoSoMoi: '', webhookKhoa: '', hoSoMoiTu: '', chaoGiuNgay: 3, guiMatKhauKhaiGiang: false };
interface TuHuy { bat: boolean; loaiDuocHuy: string[]; huyTruocGio: number; soLanHuy: number; soLanDoi: number; doiTrongNgay: number; chiHoSo: string }
const TH0: TuHuy = { bat: false, loaiDuocHuy: ['dat', 'san_tho', 'sa_hinh', 'cam_ung'], huyTruocGio: 12, soLanHuy: 3, soLanDoi: 3, doiTrongNgay: 7, chiHoSo: '4t3h' };
const TH_LOAI: [string, string][] = [['dat', 'DAT'], ['san_tho', 'Sân thô'], ['sa_hinh', 'Sa hình'], ['cam_ung', 'Cảm ứng']];
interface Tk { enabled: boolean; link: string; link2: string; dangDung: 1 | 2; matKhau: string; chiHoSo: string; laMacDinh?: boolean; cheTenDangNhap?: boolean }
const TK0: Tk = { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '123456', chiHoSo: '' };
type Field = { k: keyof Rules; label: string; hint: string; min: number; max: number };
const GROUPS: { title: string; note: string; fields: Field[] }[] = [
  { title: 'Mời học viên theo tiến độ', note: 'Việc mời lý thuyết, sân thô, treo giờ, DAT.', fields: [
    { k: 'sanThoAfterTheoryDays', label: 'Mở đăng ký và mời sân thô sau buổi lý thuyết đầu (ngày)', hint: 'Một ô duy nhất: cũng là lúc học viên tự đăng ký được sân thô, sa hình bằng link. 7 = từ tuần thứ 2. 0 = chỉ mở sau khi xong lý thuyết.', min: 0, max: 60 },
    { k: 'treoGioSauXongLyThuyetNgay', label: 'Hỏi đủ 120 giờ treo giờ: sau buổi lý thuyết cuối (ngày)', hint: '1 = ngay sáng hôm sau buổi cuối. Không cần học sân thô. Còn buổi lý thuyết sắp tới thì chưa hỏi.', min: 1, max: 60 },
    { k: 'treoGioAfterSanThoDays', label: 'Hồ sơ KHÔNG có lịch lý thuyết trong hệ thống: hỏi treo giờ sau khi đủ sân thô (ngày)', hint: 'Chỉ dùng cho hồ sơ cũ chưa nhập lịch lý thuyết.', min: 0, max: 120 },
    { k: 'treoGioSauLyThuyetNgay', label: 'Hồ sơ không có buổi lý thuyết trong hệ thống và không học sân thô: hỏi sau ngày bắt đầu lý thuyết (ngày)', hint: 'Chỉ dùng cho hồ sơ cũ chỉ ghi ngày bắt đầu lý thuyết. Mặc định 30.', min: 0, max: 180 },
    { k: 'remindEveryDays', label: 'Nhắc lại sau (ngày)', hint: 'Tính từ lần gửi thành công gần nhất.', min: 1, max: 60 },
    { k: 'boQuaNgay', label: 'Việc n8n báo "bỏ qua": không trả lại trong (ngày)', hint: 'Hết số ngày này, nếu học viên vẫn đúng điều kiện thì việc được tạo lại.', min: 1, max: 60 },
    { k: 'giaZbs', label: 'Đơn giá một tin ZBS (đồng) để ước tính chi phí', hint: 'Chỉ dùng để tính số tiền ở "Tình trạng tin theo ngày".', min: 0, max: 5000 },
    { k: 'maxReminders', label: 'Số lần nhắc tối đa mỗi loại tin', hint: 'Đủ số lần thì dừng nhắc loại tin đó cho học viên.', min: 1, max: 20 },
  ] },
  { title: 'Hỏi tài khoản học online treo giờ', note: 'Việc hỏi học viên đã có tài khoản trên website học TREO GIỜ do Bộ cấp chưa (khác lý thuyết online với giáo viên qua Zoom). Bật và nhập link ở khối bên dưới.', fields: [
    { k: 'hoiTkTreoGioDays', label: 'Hỏi lần đầu sau ngày nhận tin gửi link (ngày)', hint: 'Tính từ ngày học viên nhận được tin gửi link học online (n8n báo đã gửi, hoặc nhân viên gửi tay rồi bấm "Đã báo"). Chưa nhận link thì không hỏi. Chỉ hỏi học viên có mục lý thuyết online và chưa đủ giờ. Cùng ngày đến hạn thì hỏi trước, mời sân thô vào ngày kế tiếp.', min: 0, max: 60 },
    { k: 'hoiLaiTkDays', label: 'Học viên trả lời "chưa có" thì hỏi lại sau (ngày)', hint: 'Tính từ lúc trả lời; không tính vào số lần nhắc tối đa và không giới hạn số lần cho tới khi có tài khoản.', min: 0, max: 30 },
  ] },
  { title: 'Nhắc buổi học', note: 'Việc nhắc trước buổi lý thuyết, sân thô, DAT (n8n tự chọn giờ gửi, ví dụ 19h).', fields: [
    { k: 'nhacLichTruocNgay', label: 'Nhắc trước buổi học (ngày)', hint: '1 = nhắc ngày mai, 0 = nhắc ngay hôm học. Cũng là số ngày báo trước của thông báo trong ứng dụng (Cài đặt → Lịch gửi thông báo).', min: 0, max: 14 },
  ] },
  { title: 'Tin thông báo khác và giấy tờ', note: 'Đổi/hủy lịch, nhắc học phí, nhắc hạn đóng đợt, giấy tờ sắp hết hạn.', fields: [
    { k: 'noticeMaxAgeHours', label: 'Chỉ gửi Zalo tin thông báo trong (giờ) gần nhất', hint: 'Tin cũ hơn thì không đưa cho n8n, nhân viên vẫn báo tay ở hàng đợi "Cần báo Zalo".', min: 1, max: 168 },
    { k: 'docWarnDays', label: 'Báo giấy tờ sắp hết hạn trước (ngày)', hint: 'Báo nhóm quản lý một lần cho mỗi giấy tờ.', min: 1, max: 180 },
  ] },
];
const FIELDS: Field[] = GROUPS.flatMap((g) => g.fields);
const LOAI: [string, string, string][] = [
  ['moi_ly_thuyet', 'Mời đăng ký lý thuyết', 'Học viên chưa có lịch lý thuyết.'], ['moi_san_tho', 'Mời đăng ký sân thô', 'Sau mốc ngày ở trên.'], ['moi_san_tho_hoac_dat', 'Đủ 4 buổi sân thô: học thêm sân thô hoặc đăng ký DAT', 'Mới. Khi tắt chỉ gửi cho hồ sơ thử. Bật sau khi n8n thử xong. Sa hình và cảm ứng không có công tắc vì nhân viên báo tay ở trang Báo khách qua Zalo.'], ['hoi_treo_gio', 'Hỏi đã đủ 120 giờ treo giờ chưa', 'Khi đã học xong lý thuyết. Ưu tiên trước mời sân thô.'], ['moi_dat', 'Mời đăng ký DAT', 'Chỉ khi đủ điều kiện mở link DAT.'],
  ['bo_sung_ho_so', 'Nhắc bổ sung hồ sơ', 'Mới.'], ['kham_suc_khoe_het_han', 'Nhắc giấy khám sức khỏe sắp hết hạn', 'Mới.'], ['het_han_giay_to', 'Giấy tờ sắp hết hạn (báo nhóm)', ''], ['thong_bao', 'Tin thông báo khác (đổi lịch, học phí…)', ''],
  ['du_dieu_kien_thi', 'Báo đủ điều kiện dự thi', 'Mới.'], ['bao_lich_thi', 'Báo lịch thi', 'Mới.'], ['ket_qua_thi', 'Báo kết quả thi', 'Mới.'], ['nhan_bang', 'Báo nhận bằng', 'Mới.'],
  ['buoi_sa_hinh', 'Nhắc buổi sa hình (API buổi học)', 'Mới.'], ['buoi_cam_ung', 'Nhắc buổi cảm ứng (API buổi học)', 'Mới.'], ['buoi_thi', 'Nhắc buổi thi (API buổi học)', 'Mới.'],
  ['xac_nhan_lich', 'Xác nhận đăng ký / đổi / hủy buổi học (gửi ngay)', 'Mới. Gửi ngay qua webhook khi học viên chọn, đổi hoặc hủy buổi; cấu hình ở khối bên dưới.'],
  ['ho_so_moi', 'Chào học viên mới + mời quan tâm OA + mời lý thuyết (gửi ngay khi tạo hồ sơ)', 'Mới. Chỉ hạng có học lý thuyết theo lịch; cấu hình webhook riêng ở khối bên dưới.'],
  ['thong_bao_khoa', 'Tin khai giảng khóa (ngày lý thuyết online, chạy DAT, tháng thi, link + tài khoản treo giờ)', 'Mới. KHÔNG DÙNG, hãy để tắt: trung tâm không gửi tin khai giảng riêng và n8n chưa có luồng cho loại này. Nếu bật, việc này có thể làm các tin khác của học viên bị chờ.'],
  ['link_treo_gio', 'Tự gửi link học online 120 giờ khi đã biết trường', 'Mới. Khi tắt chỉ hồ sơ thử tự nhận. Bật sau khi n8n thử xong: mọi học viên đã biết trường mà chưa có link sẽ nhận vào lượt gửi kế tiếp.'],
  ['ghep_ruoc', 'Báo học viên khi xếp / sửa / hủy rước (gửi ngay)', 'Mới. Cả trang Ghép rước DAT và Chờ xếp rước; cùng webhook với tin xác nhận lịch. Bật thêm dòng nhắc ngày đón trong API buổi học.'],
  ['san_tho_chua_diem_danh', 'Báo nhóm nhân viên buổi sân thô đã qua chưa điểm danh', 'Chỉ khi bật "Sân thô cần điểm danh" (Cài đặt sân thô).'],
  ['cho_ghep_ruoc_qua_han', 'Báo nhóm nhân viên học viên chờ ghép rước DAT quá hạn', 'Mới. Số giờ chờ cài ở Ghép rước DAT → Cài đặt.'],
  ['hoi_tk_treo_gio', 'Hỏi đã có tài khoản học online treo giờ chưa', 'Cần bật thêm ở khối bên dưới.'], ['nhac_buoi_hoc', 'Nhắc buổi lý thuyết, sân thô, DAT ngày mai (API buổi học)', ''], ['canh_bao_tien_do', 'Báo nhóm nhân viên học viên chậm tiến độ', 'Cần bật thêm ở Cài đặt → Lịch gửi thông báo.'],
];
/** Loại tin gửi học viên có chọn kênh gửi: [mã loại ở bảng công tắc, [khóa kênh, nhãn]...]. Tin báo nhóm nhân viên không có kênh. */
const KENH: Record<string, [string, string][]> = {
  moi_ly_thuyet: [['moi_ly_thuyet', '']], moi_san_tho: [['moi_san_tho', '']], moi_san_tho_hoac_dat: [['moi_san_tho_hoac_dat', '']], hoi_treo_gio: [['hoi_treo_gio', '']], hoi_tk_treo_gio: [['hoi_tk_treo_gio', '']], moi_dat: [['moi_dat', '']],
  bo_sung_ho_so: [['bo_sung_ho_so', '']], kham_suc_khoe_het_han: [['kham_suc_khoe_het_han', '']], thong_bao: [['thong_bao_tien_do', 'Tin tiến độ'], ['thong_bao_khac', 'Tin khác']],
  du_dieu_kien_thi: [['du_dieu_kien_thi', '']], bao_lich_thi: [['bao_lich_thi', '']], ket_qua_thi: [['ket_qua_thi', '']], nhan_bang: [['nhan_bang', '']], nhac_buoi_hoc: [['nhac_buoi_hoc', '']], xac_nhan_lich: [['xac_nhan_lich', '']], ghep_ruoc: [['ghep_ruoc', '']], ho_so_moi: [['ho_so_moi', '']], thong_bao_khoa: [['thong_bao_khoa', '']], link_treo_gio: [['link_treo_gio', '']],
};
const KENH_OPT: [string, string][] = [['oa_zbs', 'OA + ZBS (tốn phí)'], ['chi_oa', 'Chỉ OA'], ['chi_oa_bo_qua', 'Chỉ OA, bỏ qua']];
interface GoiCuoi { luc: string; hv_id: string; ho_ten: string; ok: boolean; httpStatus: number; lan: number; loi: string; con_thu: boolean }
/** Lần gọi webhook hồ sơ mới gần nhất (giờ, mã HTTP) để văn phòng tự kiểm tra. */
function HsmGoiCuoi({ g }: { g: GoiCuoi | null }) {
  if (!g) return <p className="mb-0 mt-1 text-xs text-slate-500">Lần gọi gần nhất: chưa gọi lần nào.</p>;
  const ma = g.httpStatus ? `HTTP ${g.httpStatus}` : g.lan ? 'không kết nối được' : 'chưa gọi được';
  return <p className={`mb-0 mt-1 text-xs ${g.ok ? 'text-emerald-700' : 'text-red-700'}`}>Lần gọi gần nhất: {dmyHmVN(g.luc)}, hồ sơ {g.hv_id}{g.ho_ten ? ` (${g.ho_ten})` : ''}: {g.ok ? 'thành công' : 'lỗi'}, {ma}{g.lan ? `, lần ${g.lan}/3` : ''}{!g.ok && g.loi && !g.loi.includes('HTTP') ? `, ${g.loi}` : ''}{g.ok ? '.' : g.con_thu ? '. Hệ thống sẽ tự gọi lại sau khoảng 3 phút.' : '. Tin chào được chuyển vào danh sách việc của n8n.'}</p>;
}
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Tab chứa ô (theo mã ô máy chủ trả về). */
const tabCua = (k: string): 'loai' | 'moc' | 'tk' | 'huy' => (k.startsWith('tuHuyDoi.') ? 'huy' : FIELDS.some((f) => f.k === k) ? 'moc' : 'loai');
const Loi = ({ t }: { t?: string }) => (t ? <span role="alert" className="mt-0.5 block text-xs font-semibold text-danger">{t}</span> : null);

/** Cài đặt → Sân thô: các mốc ngày hệ thống dùng khi tạo danh sách việc nhắn cho n8n (API viec-can-nhan). Chỉ quản trị. */
export function N8nRulesCard() {
  const [goiCuoi, setGoiCuoi] = useState<GoiCuoi | null>(null);
  const [v, setV] = useState<Record<string, string> | null>(null), [tk, setTk] = useState<Tk>(TK0), [lb, setLb] = useState<Record<string, boolean>>({}), [kg, setKg] = useState<Record<string, string>>({}), [th, setTh] = useState<TuHuy>(TH0), [xn, setXn] = useState<XacNhan>(XN0), [gia, setGia] = useState<Record<string, number>>({}), [sec, setSec] = useState<'loai' | 'moc' | 'tk' | 'huy'>('loai'), [tuNgay, setTuNgay] = useState(''), [loi, setLoi] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/n8n-rules', { cache: 'no-store' }); if (!r.ok) return; const j: Rules = await r.json(); setGoiCuoi((j as unknown as { hoSoMoiGoiCuoi?: GoiCuoi | null }).hoSoMoiGoiCuoi ?? null); setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); setTk(j.tkTreoGio ?? TK0); setLb(j.loaiBat ?? {}); setKg(j.kenhGui ?? {}); setGia(j.giaZbsLoai ?? {}); setTh(j.tuHuyDoi ?? TH0); setXn(j.xacNhanLich ?? XN0); setTuNgay(j.chiGuiTuNgay ?? ''); }, []);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    setBusy(true); setMsg(null); setLoi({});
    const r = await fetch('/api/n8n-rules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(FIELDS.map((f) => [f.k, v?.[f.k] ?? ''])), tkTreoGio: tk, loaiBat: lb, kenhGui: kg, giaZbsLoai: gia, tuHuyDoi: th, xacNhanLich: xn, chiGuiTuNgay: tuNgay }) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) {
      const l: Record<string, string> = j.loi ?? {}, dau = Object.keys(l)[0]; setLoi(l); if (dau) setSec(tabCua(dau));   // mở đúng tab có ô sai
      setMsg({ t: dau ? 'Chưa lưu. Sửa các ô có chữ đỏ rồi bấm Lưu lại.' : j.message || 'Chưa lưu được.', bad: true }); return;
    }
    setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); setTk(j.tkTreoGio ?? TK0); setLb(j.loaiBat ?? {}); setKg(j.kenhGui ?? {}); setGia(j.giaZbsLoai ?? {}); setTh(j.tuHuyDoi ?? TH0); setXn(j.xacNhanLich ?? XN0); setTuNgay(j.chiGuiTuNgay ?? ''); setMsg({ t: 'Đã lưu.' });
  }
  if (!v) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Cài đặt tin Zalo qua n8n</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Tất cả mốc ngày và giờ của việc nhắn Zalo qua n8n chỉnh ở đây, một nơi duy nhất; lưu xong có hiệu lực ngay ở lần n8n gọi sau. Chỉ quản trị sửa được. Ô nào nhập sai sẽ báo ngay dưới ô đó và không lưu. Muốn xem điều kiện gửi viết dễ hiểu: <a href="/admin/tin-zalo" className="font-semibold text-brand hover:underline">Tin Zalo tự động</a>.</p>
      <div role="tablist" aria-label="Nhóm cài đặt n8n" className="mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {([['loai', 'Loại tin và kênh gửi'], ['moc', 'Mốc nhắc việc'], ['tk', 'Tài khoản học treo giờ'], ['huy', 'Học viên tự hủy lịch']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={sec === k} onClick={() => setSec(k)} className={`min-h-[38px] rounded-lg border px-3 text-[13px] font-bold ${sec === k ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{l}</button>)}
      </div>
      <div role="tabpanel" hidden={sec !== 'loai'}>
        <label className="mb-4 block rounded-lg border border-slate-200 p-3 text-[13px] font-bold text-slate-700">Chỉ gửi cho học viên nhập từ ngày<input type="date" value={tuNgay} onChange={(e) => setTuNgay(e.target.value)} className={`${input} mt-1 max-w-[220px] font-normal`} /><Loi t={loi.chiGuiTuNgay} /><span className="mt-1 block text-xs font-normal text-slate-500">Để trống = gửi cho mọi học viên. Áp dụng cho mọi tin Zalo tự động gửi học viên (việc 8h05, nhắc buổi học, tin gửi ngay). Khi Môi trường thử đang bật thì vẫn theo danh sách hồ sơ thử; ngày này có hiệu lực khi tắt Môi trường thử. Hạng A, A1 không bao giờ gửi.</span></label>
      <fieldset className="mb-4 min-w-0 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-[14px] font-bold text-slate-800">Loại việc n8n được nhận</legend>
        <p className="mb-2 mt-0 text-xs text-slate-500">Bật loại nào thì n8n mới nhận việc loại đó. Các loại mới (ghi "Mới") mặc định TẮT; bật dần từng loại sau khi n8n sẵn sàng. Bật lại một loại KHÔNG gửi bù tin cũ. Mỗi học viên mỗi ngày chỉ có một việc mời/nhắc (theo thứ tự ưu tiên).</p>
        <div className="mb-2 flex flex-wrap items-center gap-2"><button type="button" onClick={() => setKg(Object.fromEntries(Object.keys(kg).map((k) => [k, 'chi_oa'])))} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold">Tất cả chỉ OA (không tốn phí)</button><span className="text-xs text-slate-500">Bấm xong nhớ bấm Lưu. Kênh chỉ quyết định cách gửi tin đã tạo; bật/tắt loại tin là ô bên trái.</span></div>
        <div className="grid gap-3 sm:grid-cols-2">
          {LOAI.map(([k, label, note]) => (
            <div key={k} className="rounded-lg border border-slate-100 p-2">
              <label className="flex items-start gap-2 text-[13px] font-bold text-slate-700"><input type="checkbox" checked={lb[k] === true} onChange={(e) => setLb({ ...lb, [k]: e.target.checked })} className="mt-0.5 size-4" /><span>{label}{note ? <span className="block text-xs font-normal text-slate-500">{note}</span> : null}</span></label>
              {(KENH[k] ?? []).map(([kk, nhan]) => (
                <div key={kk} className="ml-6 mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>Kênh gửi{nhan ? ' (' + nhan + ')' : ''}:</span>
                  <select value={kg[kk] ?? 'chi_oa'} onChange={(e) => setKg({ ...kg, [kk]: e.target.value })} aria-label={'Kênh gửi ' + label + (nhan ? ' ' + nhan : '')} className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2 text-xs">{KENH_OPT.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
                  {kk in gia ? <label className="flex items-center gap-1">giá ZBS ~<input type="number" min={0} max={5000} value={gia[kk]} onChange={(e) => setGia({ ...gia, [kk]: e.target.value as unknown as number })} className="min-h-[32px] w-20 rounded-lg border border-slate-300 px-2 text-xs" />đ/tin</label> : null}
                  <Loi t={loi[`giaZbsLoai.${kk}`]} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </fieldset>
        <fieldset className="mb-4 min-w-0 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-[14px] font-bold text-slate-800">Tin xác nhận đăng ký / đổi / hủy buổi học</legend>
          <p className="mb-2 mt-0 text-xs text-slate-500">Khi bật loại tin "Xác nhận…" ở trên, hệ thống gọi webhook n8n NGAY khi học viên chọn, đổi hoặc hủy buổi (nhân viên đổi hoặc hủy trên web cũng gửi). Webhook lỗi 3 lần hoặc chưa nhập địa chỉ thì tin vào danh sách việc lúc 8h05 như các loại khác. Khóa gửi kèm là khóa n8n đã lưu ở "Kết nối n8n".</p>
          <div className="mb-3 flex flex-wrap gap-4 text-[13px] font-bold text-slate-700"><span>Gửi tin khi:</span>{([['dangKy', 'Đăng ký buổi'], ['doi', 'Đổi buổi'], ['huy', 'Hủy buổi']] as const).map(([k, l]) => <label key={k} className="flex items-center gap-1.5 font-normal"><input type="checkbox" checked={xn[k]} onChange={(e) => setXn({ ...xn, [k]: e.target.checked })} className="size-4" />{l}</label>)}</div>
          <label className="block text-[13px] font-bold text-slate-700">Địa chỉ webhook n8n nhận tin xác nhận (https)<input type="url" inputMode="url" value={xn.webhook} onChange={(e) => setXn({ ...xn, webhook: e.target.value })} placeholder="https://…/webhook/lich-hoc-xac-nhan" className={`${input} mt-1 font-normal`} /></label>
          <label className="mt-3 block text-[13px] font-bold text-slate-700">Địa chỉ webhook n8n nhận tin hồ sơ mới (https)<input type="url" inputMode="url" value={xn.webhookHoSoMoi ?? ''} onChange={(e) => setXn({ ...xn, webhookHoSoMoi: e.target.value })} placeholder="https://…/webhook/lich-hoc-ho-so-moi" className={`${input} mt-1 font-normal`} /></label>
          <HsmGoiCuoi g={goiCuoi} />
          <label className="mt-3 block text-[13px] font-bold text-slate-700">Địa chỉ webhook n8n nhận tin khai giảng khóa (https, không bắt buộc)<input type="url" inputMode="url" value={xn.webhookKhoa ?? ''} onChange={(e) => setXn({ ...xn, webhookKhoa: e.target.value })} placeholder="https://…/webhook/lich-hoc-khai-giang" className={`${input} mt-1 font-normal`} /><span className="mt-1 block text-xs font-normal text-slate-500">Có địa chỉ này thì bấm "Gửi tin khai giảng" ở trang Lớp học sẽ gửi ngay; để trống thì n8n nhận ở lần lấy việc kế tiếp.</span></label>
          <label className="mt-3 block text-[13px] font-bold text-slate-700">Tin chào học viên mới: áp dụng cho hồ sơ tạo từ ngày<input type="date" value={xn.hoSoMoiTu ?? ''} onChange={(e) => setXn({ ...xn, hoSoMoiTu: e.target.value })} className={`${input} mt-1 max-w-[220px] font-normal`} /><Loi t={loi['xacNhanLich.hoSoMoiTu']} /><span className="mt-1 block text-xs font-normal text-slate-500">Khi bật loại tin &quot;Chào học viên mới&quot;, học viên chưa được chào bị giữ lại mọi tin khác (học phí, tiến độ…) cho tới khi n8n báo đã chào. Chỉ áp dụng cho hồ sơ tạo từ ngày này; để trống = chỉ hồ sơ tạo sau lúc bật loại tin.</span></label>
          <label className="mt-3 block text-[13px] font-bold text-slate-700">Giữ các tin khác chờ tin chào tối đa (ngày)<input type="number" inputMode="numeric" min={1} max={30} value={xn.chaoGiuNgay ?? 3} onChange={(e) => setXn({ ...xn, chaoGiuNgay: e.target.value })} className={`${input} mt-1 max-w-[220px] font-normal`} /><Loi t={loi['xacNhanLich.chaoGiuNgay']} /><span className="mt-1 block text-xs font-normal text-slate-500">Quá số ngày này mà n8n chưa báo đã gửi tin chào thì các tin khác của học viên được gửi bình thường; tin chào vẫn nằm trong danh sách việc. n8n báo bỏ qua (không có Zalo, gửi ZBS lỗi…) thì thả ngay. Mặc định 3.</span></label>
          <label className="mt-3 flex items-start gap-2 text-[13px] text-slate-700"><input type="checkbox" checked={xn.guiMatKhauKhaiGiang === true} onChange={(e) => setXn({ ...xn, guiMatKhauKhaiGiang: e.target.checked })} className="mt-0.5 size-4" /><span><b>Gửi kèm mật khẩu mặc định trong tin link học online và tin khai giảng</b><span className="block text-xs text-slate-500">Tắt (mặc định): tin ghi mật khẩu do trung tâm gửi riêng, và không kèm mật khẩu trong dữ liệu gửi n8n.</span></span></label>
        </fieldset>
      </div>
      <div role="tabpanel" hidden={sec !== 'moc'}>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="mb-4 min-w-0 border-0 p-0">
          <legend className="mb-0.5 p-0 text-[14px] font-bold text-slate-800">{g.title}</legend>
          <p className="mb-2 mt-0 text-xs text-slate-500">{g.note}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.fields.map((f) => (
              <label key={f.k} className="block text-[13px] font-bold text-slate-700">{f.label}
                <input type="number" inputMode="numeric" min={f.min} max={f.max} value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} aria-invalid={!!loi[f.k]} className={`${input} mt-1 font-normal${loi[f.k] ? ' !border-red-500' : ''}`} />
                <Loi t={loi[f.k]} />
                {f.hint ? <span className="mt-0.5 block text-xs font-normal text-slate-500">{f.hint}</span> : null}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      </div>
      <div role="tabpanel" hidden={sec !== 'huy'}>
        <fieldset className="mb-4 min-w-0 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-[14px] font-bold text-slate-800">Học viên tự hủy buổi qua Zalo</legend>
          <p className="mb-3 mt-0 text-xs text-slate-500">Học viên nhắn Zalo OA, n8n gọi hệ thống để hủy đúng quy tắc dưới đây (không cần nhân viên thao tác). Chỉ học viên đã gắn đúng tài khoản Zalo mới tự hủy được. Buổi thi và lý thuyết không tự hủy. Mặc định TẮT.</p>
          <label className="mb-3 flex items-start gap-2 text-[13px] font-bold text-slate-700"><input type="checkbox" checked={th.bat} onChange={(e) => setTh({ ...th, bat: e.target.checked })} className="mt-0.5 size-4" /><span>Bật học viên tự hủy lịch<span className="block text-xs font-normal text-slate-500">Muốn thử trước thì giữ ô "Chỉ áp cho hồ sơ" bên dưới (mặc định 4t3h).</span></span></label>
          <div className="mb-3 flex flex-wrap gap-4 text-[13px] font-bold text-slate-700"><span>Loại buổi được tự hủy:</span>{TH_LOAI.map(([k, l]) => <label key={k} className="flex items-center gap-1.5 font-normal"><input type="checkbox" checked={th.loaiDuocHuy.includes(k)} onChange={(e) => setTh({ ...th, loaiDuocHuy: e.target.checked ? [...th.loaiDuocHuy, k] : th.loaiDuocHuy.filter((x) => x !== k) })} className="size-4" />{l}</label>)}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {([['huyTruocGio', 'Phải hủy trước giờ bắt đầu ít nhất (giờ)', 0, 168], ['soLanHuy', 'Số lần tự hủy tối đa mỗi khóa', 0, 50], ['soLanDoi', 'Số lần tự đổi tối đa mỗi khóa', 0, 50], ['doiTrongNgay', 'Link chọn lịch mới dùng được trong (ngày)', 1, 30]] as const).map(([k, l, mn, mx]) => <label key={k} className="block text-[13px] font-bold text-slate-700">{l}<input type="number" min={mn} max={mx} value={th[k]} onChange={(e) => setTh({ ...th, [k]: e.target.value as unknown as number })} aria-invalid={!!loi[`tuHuyDoi.${k}`]} className={`${input} mt-1 font-normal${loi[`tuHuyDoi.${k}`] ? ' !border-red-500' : ''}`} /><Loi t={loi[`tuHuyDoi.${k}`]} /></label>)}
            <label className="block text-[13px] font-bold text-slate-700">Chỉ áp cho hồ sơ (mã hv_id, cách nhau dấu phẩy)<input type="text" value={th.chiHoSo} onChange={(e) => setTh({ ...th, chiHoSo: e.target.value })} placeholder="để trống = mọi học viên" className={`${input} mt-1 font-normal`} /><span className="mt-0.5 block text-xs font-normal text-slate-500">Để trống thì áp cho mọi học viên khi đã bật.</span></label>
          </div>
        </fieldset>
      </div>
      <div role="tabpanel" hidden={sec !== 'tk'}>
      <fieldset className="mb-4 min-w-0 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-[14px] font-bold text-slate-800">Tài khoản học online treo giờ</legend>
        <label className="mb-3 flex items-start gap-2 text-[13px] font-bold text-slate-700"><input type="checkbox" checked={tk.enabled} onChange={(e) => setTk({ ...tk, enabled: e.target.checked })} className="mt-0.5 size-4" />
          <span>Bật hỏi tài khoản treo giờ qua n8n<span className="block text-xs font-normal text-slate-500">Mặc định tắt. Bật xong, n8n sẽ nhắn học viên đủ điều kiện từ lần gọi sau. Muốn thử trước thì điền "Chỉ áp cho hồ sơ" bên dưới.</span></span></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="block text-[13px] font-bold text-slate-700 sm:col-span-2">
            <div className="flex items-center justify-between gap-2"><label htmlFor="tk-link">Link 1 của website học treo giờ do Bộ cấp</label>
              <label className="flex items-center gap-1.5 text-[13px] font-semibold text-brand"><input type="radio" name="tk-dang-dung" checked={tk.dangDung === 1} onChange={() => setTk({ ...tk, dangDung: 1 })} className="size-4" />Đang dùng</label></div>
            <input id="tk-link" type="url" inputMode="url" placeholder="https://…" value={tk.link} onChange={(e) => setTk({ ...tk, link: e.target.value })} className={`${input} mt-1 font-normal${tk.dangDung === 1 ? ' border-brand' : ''}`} />
          </div>
          <div className="block text-[13px] font-bold text-slate-700 sm:col-span-2">
            <div className="flex items-center justify-between gap-2"><label htmlFor="tk-link2">Link 2 của website học treo giờ do Bộ cấp</label>
              <label className="flex items-center gap-1.5 text-[13px] font-semibold text-brand"><input type="radio" name="tk-dang-dung" checked={tk.dangDung === 2} onChange={() => setTk({ ...tk, dangDung: 2 })} className="size-4" />Đang dùng</label></div>
            <input id="tk-link2" type="url" inputMode="url" placeholder="https://…" value={tk.link2} onChange={(e) => setTk({ ...tk, link2: e.target.value })} className={`${input} mt-1 font-normal${tk.dangDung === 2 ? ' border-brand' : ''}`} />
          </div>
          <p className="-mt-1 mb-0 text-xs font-normal text-slate-500 sm:col-span-2"><strong className="font-semibold text-slate-700">Học viên nhận link theo trường của khóa, khóa chưa chọn thì theo hồ sơ</strong> (Cài đặt → <a href="/admin/truong-dao-tao" className="font-semibold text-brand hover:underline">Trường đào tạo</a>); chưa nhận tin gửi link thì không bị hỏi. Hai link ở đây là link chung, chỉ dùng khi gửi thử. Chọn link đang dùng: tin gửi học viên dùng link này, link còn lại gửi kèm cho n8n để ghi thêm nếu cần. Đây là website của Bộ để học viên tự học treo giờ, KHÔNG phải link Zoom lý thuyết với giáo viên. Nhập đủ <b>http://</b> hoặc <b>https://</b>. Tin đã gửi không tự đổi link khi anh đổi lựa chọn.</p>
          <label className="block text-[13px] font-bold text-slate-700">Mật khẩu mặc định gửi kèm tin
            <input type="password" autoComplete="new-password" value={tk.matKhau} onChange={(e) => setTk({ ...tk, matKhau: e.target.value })} maxLength={60} placeholder="Đã lưu. Để trống = giữ nguyên, nhập để đổi" className={`${input} mt-1 font-normal`} />
            {tk.laMacDinh !== undefined && !tk.matKhau ? <span className="mt-0.5 block text-xs font-normal text-slate-700">{tk.laMacDinh ? <>Đang dùng mật khẩu <b>mặc định 123456</b> (tin gửi học viên ghi 123456). Nhập mật khẩu khác để đổi.</> : <>Đang dùng <b>mật khẩu riêng</b> đã lưu (ô để trống để giấu mật khẩu).</>}</span> : null}
            <span className="mt-0.5 block text-xs font-normal text-slate-500">Tên đăng nhập trên website của Bộ là số CCCD trong hồ sơ học viên (hồ sơ chưa có CCCD thì tin không có tên đăng nhập).</span></label>
            <label className="mb-3 flex items-start gap-2 text-[13px] text-slate-700"><input type="checkbox" checked={tk.cheTenDangNhap === true} onChange={(e) => setTk({ ...tk, cheTenDangNhap: e.target.checked })} className="mt-0.5 size-4" /><span><b>Che số CCCD trong tin hỏi tài khoản</b> (chỉ gửi 4 số cuối)<span className="block text-xs text-slate-500">Chỉ bật sau khi bên n8n báo đã chuyển sang dùng ô &quot;tai_khoan&quot;; bật sớm hơn thì tin sẽ thiếu tên đăng nhập.</span></span></label>
          <label className="block text-[13px] font-bold text-slate-700">Chỉ áp cho hồ sơ (mã hv_id, cách nhau dấu phẩy)
            <input type="text" value={tk.chiHoSo} onChange={(e) => setTk({ ...tk, chiHoSo: e.target.value })} placeholder="để trống = mọi học viên đủ điều kiện" className={`${input} mt-1 font-normal`} />
            <span className="mt-0.5 block text-xs font-normal text-slate-500">Dùng để thử với học viên "… Test" trước khi áp cho tất cả.</span></label>
        </div>
      </fieldset>
      </div>
      <div className="mt-3"><Button size="sm" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</Button></div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </Card>
  );
}
