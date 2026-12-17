import { redirect } from 'next/navigation';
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
import { SheetSyncCard } from '@/components/schedule/SheetSyncCard';
import { N8nHookCard } from '@/components/schedule/N8nHookCard';
import { N8nRulesCard } from '@/components/schedule/N8nRulesCard';

export const metadata: Metadata = { title: 'Cấu hình sân thô' };
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Cài đặt → Sân thô: số học viên tối đa mỗi buổi, thời lượng gợi ý và tự xếp sân thô cho mọi học viên. */
export default async function SanThoSettingsPage() {
  const { me, shell } = await requirePage('cai-dat-san-tho');
  if (!isAdmin(me)) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được đổi cấu hình sân thô.', type: 'error' }));
  const r = await api<{ sanThoMax: number; sanThoDuration: number; sanThoAuto?: boolean; sanThoPropose?: boolean; sanThoProposeDays?: number; earlyDat?: boolean; sanThoLinkAuto?: boolean; datMax?: number }>('/practice/config');
  const c = r.data ?? { sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false }, admin = true;
  return (
    <>
      <PageHeader me={me} slug="cai-dat-san-tho" title="Cấu hình sân thô" pending={shell.pending} />
      <Card>
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Cấu hình sân thô</h2>
        <form action={sanThoConfigAction} className="flex flex-wrap items-end gap-3 text-sm">
          <label className="grid gap-1 font-bold text-slate-700">Tối đa học viên mỗi buổi<select name="sanThoMax" defaultValue={c.sanThoMax} disabled={!admin} className={`${sel} font-normal`}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="grid gap-1 font-bold text-slate-700">Thời lượng gợi ý<select name="sanThoDuration" defaultValue={c.sanThoDuration} disabled={!admin} className={`${sel} font-normal`}>{[60, 75, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}</select></label>
          <label className="flex items-center gap-2 font-bold text-slate-700"><input type="checkbox" name="sanThoAuto" value="1" defaultChecked={!!c.sanThoAuto} disabled={!admin} className="size-4 accent-brand" />Tự xếp sân thô cho mọi học viên</label>
          <label className="flex items-center gap-2 font-bold text-slate-700"><input type="checkbox" name="earlyDat" value="1" defaultChecked={!!c.earlyDat} disabled={!admin} className="size-4 accent-brand" />Cho học viên học sớm (chưa xong lý thuyết) được xếp cả đường trường (DAT)</label>
          <label className="flex items-center gap-2 font-bold text-slate-700"><input type="checkbox" name="sanThoPropose" value="1" defaultChecked={c.sanThoPropose !== false} disabled={!admin} className="size-4 accent-brand" />Tự đề xuất sân thô khi học viên xong lý thuyết</label>
          <label className="grid gap-1 font-bold text-slate-700">Bắt đầu sau khi xong lý thuyết<select name="sanThoProposeDays" defaultValue={c.sanThoProposeDays ?? 2} disabled={!admin} className={`${sel} font-normal`}>{[0, 1, 2, 3, 4, 5, 7].map((n) => <option key={n} value={n}>{n === 0 ? 'Ngay hôm sau' : `${n} ngày`}</option>)}</select></label>
          <label className="flex items-center gap-2 font-bold text-slate-700"><input type="checkbox" name="sanThoLinkAuto" value="1" defaultChecked={!!c.sanThoLinkAuto} disabled={!admin} className="size-4 accent-brand" />Link đăng ký sân thô: tự xếp luôn, không cần duyệt</label>
          <label className="grid gap-1 font-bold text-slate-700">Buổi DAT học viên tự đặt<select name="datMax" defaultValue={c.datMax ?? 2} disabled={!admin} className={`${sel} font-normal`}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? '1 người (không ghép)' : `Ghép tối đa ${n} người cùng hạng`}</option>)}</select></label>
          {admin ? <Button type="submit" variant="secondary">Lưu</Button> : null}
        </form>
        <p className="mb-0 mt-3 text-[13px] text-slate-500">Đề xuất tự động: mỗi ngày hệ thống quét học viên đã xong lý thuyết, chọn sẵn giờ, thầy, xe cho sân thô rồi gửi cho Sắp lịch duyệt ở trang Chờ xếp. Chưa duyệt thì chưa báo học viên. Không xếp được thì báo Sắp lịch.</p>
        <p className="mb-0 mt-3 text-[13px] text-slate-500">Link học viên dùng 3 khối giờ cố định: Sáng 7h30–11h, Chiều 13h–17h, Tối 17h30–20h30. Mỗi buổi do một thầy và một xe phụ trách, các học viên (tối đa số ở ô "Tối đa học viên mỗi buổi") chia nhau học trong khối; mỗi học viên tính 1 buổi. Tự xếp luôn (link học viên): học viên chọn buổi Sáng/Chiều/Tối rồi Lưu, hệ thống tự chọn thầy, xe không trùng lịch và tạo buổi chính thức ngay, báo kết quả từng buổi trên trang đăng ký. Người sắp lịch xem lại ở mục "Vừa tự xếp" (trang Đăng ký lịch học) và đổi thầy/xe hoặc hủy nếu cần. Tắt thì đề nghị vẫn chờ duyệt như cũ.</p>
        <p className="mb-0 mt-2 text-[13px] text-slate-500">Sân thô là nội dung tự chọn (không tính vào điều kiện thi). Mặc định chỉ xếp cho người đã chọn học (học viên tự chọn ở trang Sân thô, hoặc tích "Kèm sân thô" khi xem trước Xếp trọn gói). Bật "Tự xếp sân thô cho mọi học viên" thì Xếp trọn gói và Chạy tự động toàn bộ tự xếp sân thô cho tất cả học viên còn thiếu, trừ người đã ghi rõ không học.</p>
      </Card>
      <SheetSyncCard />
      <ProfileSheetCard />
      <N8nHookCard />
      <N8nRulesCard />
    </>
  );
}
