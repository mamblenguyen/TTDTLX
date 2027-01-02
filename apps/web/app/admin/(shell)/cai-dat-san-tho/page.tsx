import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { requirePage } from '@/lib/guard';
import { isAdmin } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { sanThoConfigAction } from './actions';
import { ProfileSheetCard } from '@/components/schedule/ProfileSheetCard';
import { SoSanhSheetCard } from '@/components/schedule/SoSanhSheetCard';
import { SheetSyncCard } from '@/components/schedule/SheetSyncCard';
import { SheetGocCard } from '@/components/schedule/SheetGocCard';
import { N8nHookCard } from '@/components/schedule/N8nHookCard';
import { N8nRulesCard } from '@/components/schedule/N8nRulesCard';
import { N8nTestEnvNote } from '@/components/schedule/N8nTestEnvNote';
import { N8nPreviewCard } from '@/components/schedule/N8nPreviewCard';
import { N8nStatusCard } from '@/components/schedule/N8nStatusCard';
import { ZaloOaStatsCard } from '@/components/schedule/ZaloOaStatsCard';

export const metadata: Metadata = { title: 'Cài đặt xếp lịch và tích hợp' };
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Cài đặt → Sân thô, chia tab: quy tắc xếp lịch, kết nối Google, sheet lịch học (LLV), sheet hồ sơ, n8n. */
const GROUPS: { title: string; tabs: (readonly [string, string])[] }[] = [
  { title: 'Xếp lịch thực hành', tabs: [['quy-tac', 'Quy tắc xếp lịch']] },
  { title: 'Google Sheet', tabs: [['google', 'Kết nối Google'], ['llv', 'Sheet lịch học'], ['ho-so', 'Sheet hồ sơ']] },
  { title: 'Tin Zalo qua n8n', tabs: [['n8n-ket-noi', 'Kết nối n8n'], ['n8n', 'Loại tin, kênh gửi và mốc nhắc'], ['n8n-tinh-trang', 'Tình trạng tin theo ngày']] },
];
const TABS = GROUPS.flatMap((g) => g.tabs);
const group = 'rounded-lg border border-slate-200 p-3';
const legend = 'px-1 text-[13px] font-extrabold uppercase text-brand';
type Tuan = { bat: boolean; soBuoi: number; ngayMoi: number[]; hienThi: 'tuan_sau' | 'tuan_nay_va_sau' | 'n_ngay'; soNgay: number; moiNgay1?: boolean; moiDauNgay?: boolean };
const TUAN0: Tuan = { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true };
const THU: [number, string][] = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [7, 'CN']];
/** Nhóm cài đặt "chọn lịch theo tuần" cho một loại link (sân thô / DAT). */
function TuanFields({ k, label, t, admin, sel, check, box }: { k: string; label: string; t: Tuan; admin: boolean; sel: string; check: string; box: string }) {
  return (
    <div className="grid gap-2 rounded-lg border border-slate-200 p-3">
      <label className={check}><input type="checkbox" name={`${k}_bat`} value="1" defaultChecked={t.bat} disabled={!admin} className={box} />{label}: chọn lịch theo tuần</label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid w-fit gap-1 font-bold text-slate-700">Tối đa buổi (ngày) mỗi tuần<select name={`${k}_soBuoi`} defaultValue={t.soBuoi} disabled={!admin} className={`${sel} font-normal`}>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} buổi</option>)}</select></label>
        <label className="grid w-fit gap-1 font-bold text-slate-700">Lịch hiển thị trên trang chọn<select name={`${k}_hienThi`} defaultValue={t.hienThi} disabled={!admin} className={`${sel} font-normal`}><option value="tuan_sau">Chỉ tuần sau</option><option value="tuan_nay_va_sau">Tuần này và tuần sau</option><option value="n_ngay">Số ngày tới</option></select></label>
        <label className="grid w-fit gap-1 font-bold text-slate-700">Số ngày tới (khi chọn "Số ngày tới")<select name={`${k}_soNgay`} defaultValue={t.soNgay} disabled={!admin} className={`${sel} font-normal`}>{[7, 10, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}</select></label>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className={check}><input type="checkbox" name={`${k}_moiNgay1`} value="1" defaultChecked={t.moiNgay1 !== false} disabled={!admin} className={box} />Mỗi ngày tối đa 1 buổi</label>
        <label className={check}><input type="checkbox" name={`${k}_moiDauNgay`} value="1" defaultChecked={t.moiDauNgay !== false} disabled={!admin} className={box} />Lần mời đầu gửi ngay khi đủ điều kiện</label>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13px]"><span className="font-bold text-slate-700">Gửi tin mời chọn lịch vào:</span>{THU.map(([n, l]) => <label key={n} className="flex items-center gap-1"><input type="checkbox" name={`${k}_ngayMoi`} value={n} defaultChecked={t.ngayMoi.includes(n)} disabled={!admin} className={box} />{l}</label>)}</div>
    </div>
  );
}
const check = 'flex items-start gap-2 font-bold text-slate-700';
const box = 'mt-0.5 size-4 shrink-0 accent-brand';

export default async function SanThoSettingsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('cai-dat-san-tho');
  if (!isAdmin(me)) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được đổi cấu hình sân thô.', type: 'error' }));
  // Google trả về sau khi kết nối (?oauth=…) thì mở đúng tab sheet lịch học
  const tab = TABS.find(([k]) => k === searchParams.tab)?.[0] ?? (searchParams.oauth ? 'google' : 'quy-tac');
  const r = await api<{ sanThoMax: number; sanThoDuration: number; sanThoAuto?: boolean; sanThoPropose?: boolean; sanThoProposeDays?: number; earlyDat?: boolean; sanThoLinkAuto?: boolean; datMax?: number; chuaCoLichLyThuyet?: string; datCanXongSanTho?: boolean; sanThoCanDiemDanh?: boolean; tuanSanTho?: Tuan; tuanDat?: Tuan; tuanSaHinh?: Tuan }>('/practice/config');
  const c = r.data ?? { sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false }, admin = true;
  return (
    <>
      <PageHeader me={me} slug="cai-dat-san-tho" title="Cài đặt xếp lịch và tích hợp" pending={shell.pending} />
      <nav aria-label="Mục cấu hình" className="mb-4 grid gap-3 border-b border-slate-200 pb-3">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <div className="mb-1.5 text-[12px] font-extrabold uppercase tracking-wide text-slate-500">{g.title}</div>
            <div className="flex flex-wrap gap-2">{g.tabs.map(([k, label]) => <Link key={k} href={adminUrl('cai-dat-san-tho', { tab: k })} aria-current={tab === k ? 'page' : undefined} className={`inline-flex min-h-[40px] items-center rounded-lg border px-4 text-sm font-bold no-underline ${tab === k ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</Link>)}</div>
          </div>
        ))}
      </nav>
      {tab === 'quy-tac' ? (
        <Card>
          <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Quy tắc xếp lịch</h2>
          <form action={sanThoConfigAction} className="grid gap-3 text-sm">
            <fieldset className={group}>
              <legend className={legend}>Buổi sân thô</legend>
              <div className="flex flex-wrap items-end gap-4">
                <label className="grid gap-1 font-bold text-slate-700">Tối đa học viên mỗi buổi<select name="sanThoMax" defaultValue={c.sanThoMax} disabled={!admin} className={`${sel} font-normal`}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                <label className="grid gap-1 font-bold text-slate-700">Thời lượng gợi ý<select name="sanThoDuration" defaultValue={c.sanThoDuration} disabled={!admin} className={`${sel} font-normal`}>{[60, 75, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}</select></label>
              </div>
              <label className={`${check} mt-2`}><input type="checkbox" name="sanThoCanDiemDanh" value="1" defaultChecked={c.sanThoCanDiemDanh === true} disabled={!admin} className={box} />Sân thô cần điểm danh</label>
              <p className="mb-0 mt-1 text-xs text-slate-500"><b>Tắt</b> (mặc định): buổi sân thô đã qua giờ kết thúc, không bị ghi vắng và không bị hủy thì tự tính là đã học, không cần điểm danh. <b>Bật</b>: chỉ buổi được điểm danh <em>có mặt</em> mới tính đã học; buổi đã qua mà chưa điểm danh sẽ được báo nhóm nhân viên mỗi sáng (việc n8n "Báo nhóm nhân viên buổi sân thô chưa điểm danh", bật ở Loại tin). Áp cho tiến độ trên hồ sơ, mời sân thô, xong sân thô (hỏi 120 giờ, mở DAT).</p>
            </fieldset>
            <fieldset className={group}>
              <legend className={legend}>Tự xếp và đề xuất sân thô</legend>
              <div className="grid gap-2">
                <label className={check}><input type="checkbox" name="sanThoAuto" value="1" defaultChecked={!!c.sanThoAuto} disabled={!admin} className={box} />Tự xếp sân thô cho mọi học viên</label>
                <label className={check}><input type="checkbox" name="sanThoPropose" value="1" defaultChecked={c.sanThoPropose !== false} disabled={!admin} className={box} />Tự đề xuất sân thô từ tuần học thứ 2 (buổi lý thuyết đầu + số ngày "học sớm" ở Lịch lý thuyết), hoặc khi học viên xong lý thuyết (Sắp lịch duyệt)</label>
                <label className="grid w-fit gap-1 font-bold text-slate-700">Học viên đã xong lý thuyết: bắt đầu sau<select name="sanThoProposeDays" defaultValue={c.sanThoProposeDays ?? 2} disabled={!admin} className={`${sel} font-normal`}>{[0, 1, 2, 3, 4, 5, 7].map((n) => <option key={n} value={n}>{n === 0 ? 'Ngay hôm sau' : `${n} ngày`}</option>)}</select></label>
              </div>
            </fieldset>
            <fieldset className={group}>
              <legend className={legend}>Link học viên tự đăng ký</legend>
              <p className="mb-2 mt-0 text-[13px] text-slate-500">Ba khối giờ: Sáng 7h30–11h, Chiều 13h–17h, Tối 17h30–20h30. Chỉ đăng ký trước 10 ngày.</p>
              <label className={check}><input type="checkbox" name="sanThoLinkAuto" value="1" defaultChecked={!!c.sanThoLinkAuto} disabled={!admin} className={box} />Sân thô: xếp luôn, không cần duyệt</label>
            </fieldset>
            <fieldset className={group}>
              <legend className={legend}>DAT (đường trường)</legend>
              <div className="grid gap-2">
                <label className="grid w-fit gap-1 font-bold text-slate-700">Buổi DAT học viên tự đặt<select name="datMax" defaultValue={c.datMax ?? 2} disabled={!admin} className={`${sel} font-normal`}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? '1 người (không ghép)' : `Ghép tối đa ${n} người cùng hạng`}</option>)}</select></label>
                <label className={check}><input type="checkbox" name="earlyDat" value="1" defaultChecked={!!c.earlyDat} disabled={!admin} className={box} />Cho học viên học sớm (chưa xong lý thuyết) được xếp cả DAT (nhân viên xếp lịch; link học viên vẫn chờ xong lý thuyết)</label>
                <label className={check}><input type="checkbox" name="datCanXongSanTho" value="1" defaultChecked={c.datCanXongSanTho !== false} disabled={!admin} className={box} />Link DAT chỉ mở khi học viên đã học đủ 4 buổi sân thô (không tính học viên được miễn sân thô)</label>
                <label className="grid w-fit gap-1 font-bold text-slate-700">Hồ sơ chưa có lịch lý thuyết trong hệ thống<select name="chuaCoLichLyThuyet" defaultValue={c.chuaCoLichLyThuyet === 'mo' ? 'mo' : 'dong'} disabled={!admin} className={`${sel} font-normal`}><option value="dong">Chưa mở link thực hành (khuyến nghị)</option><option value="mo">Vẫn mở như trước</option></select></label>
              </div>
            </fieldset>
            <fieldset className={group}>
              <legend className={legend}>Chọn lịch theo tuần (link học viên tự đặt)</legend>
              <p className="mb-2 mt-0 text-xs text-slate-500">Bật cho loại nào thì trang chọn lịch của loại đó chỉ hiện các ngày theo "Lịch hiển thị", mỗi tuần (Thứ 2 → Chủ nhật) chọn tối đa số buổi đã cài (tính cả buổi đã xếp và buổi đang chờ duyệt), và tin mời chọn lịch (n8n) chỉ gửi vào các thứ đã tick. Đổi buổi sang ngày khác cùng tuần luôn được. Học viên được mời liên tiếp đủ số lần tối đa mà không chọn thì dừng mời và nhân viên nhận cảnh báo tiến độ; có chọn thì đếm lại từ đầu. Điều kiện cũ vẫn giữ (xong lý thuyết / học sớm, xong sân thô mới mở DAT, sa hình không tự mời, nhân viên báo tay…). Nhân viên xếp tay, Xếp trọn gói không bị giới hạn. Tắt = như trước.</p>
              <div className="grid gap-3">
                <TuanFields k="tuanSanTho" label="Sân thô" t={c.tuanSanTho ?? TUAN0} admin={admin} sel={sel} check={check} box={box} />
                <TuanFields k="tuanDat" label="DAT" t={c.tuanDat ?? TUAN0} admin={admin} sel={sel} check={check} box={box} />
                <TuanFields k="tuanSaHinh" label="Sa hình" t={c.tuanSaHinh ?? TUAN0} admin={admin} sel={sel} check={check} box={box} />
              </div>
            </fieldset>
            {admin ? <div><Button type="submit">Lưu quy tắc</Button></div> : null}
          </form>
        </Card>
      ) : null}
      {tab === 'google' ? <SheetSyncCard part="connect" /> : null}
      {tab === 'llv' ? <><SheetGocCard /><SheetSyncCard /></> : null}
      {tab === 'ho-so' ? <ProfileSheetCard /> : null}
      {tab === 'ho-so' ? <SoSanhSheetCard /> : null}
      {tab === 'n8n-ket-noi' ? <><N8nHookCard /><N8nTestEnvNote /></> : null}
      {tab.startsWith('n8n') ? <p className="mt-4 text-[13px] text-slate-600">Muốn thử từng tin Zalo với hồ sơ thử (không chờ 8h05 hay 19h): <Link href="/admin/thu-tin-zalo" className="font-semibold text-brand underline">Mở trang thử tin</Link> (chỉ quản trị cấp cao).</p> : null}
      {tab === 'n8n' ? <><N8nTestEnvNote /><N8nRulesCard /></> : null}
      {tab === 'n8n-tinh-trang' ? <><N8nStatusCard /><ZaloOaStatsCard /><N8nPreviewCard /></> : null}
    </>
  );
}
