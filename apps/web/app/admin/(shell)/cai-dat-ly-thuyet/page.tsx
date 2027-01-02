import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { isAdmin } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { saveTheoryConfigAction } from './actions';

export const metadata: Metadata = { title: 'Lịch lý thuyết' };

const WD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
interface Mode { weekday: number; start: string; end: string; place?: string; joinUrl?: string; passcode?: string }
interface Data { config: { online: Mode; offline: Mode; sessions: number; leadHours: number; earlyAfterDays?: number; teacherId: number; enabled: boolean; autoApprove?: boolean; licenses: string[]; lms?: { url: string; account: string; password: string } }; teacher: { id: number; name: string } | null; teachers: { id: number; name: string; type: string }[] }

/** Cài đặt → Lịch lý thuyết: thứ, giờ, địa chỉ, link học dùng chung cho mọi học viên (chỉ quản trị viên sửa được). */
export default async function TheoryConfigPage() {
  const { me, shell } = await requirePage('cai-dat-ly-thuyet');
  const r = await api<Data>('/theory/config');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const { config: g, teacher, teachers } = r.data, admin = isAdmin(me), dis = !admin;
  const mode = (k: 'online' | 'offline', title: string) => {
    const m = g[k];
    return (
      <Card className="mb-5" key={k}>
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">{title}</h2>
        <div className="grid gap-x-5 sm:grid-cols-3">
          <div className="mb-4"><label htmlFor={`${k}_weekday`} className={lab}>Ngày học trong tuần</label><select id={`${k}_weekday`} name={`${k}_weekday`} defaultValue={m.weekday} disabled={dis} className={select}>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{WD[d]}</option>)}</select></div>
          <BizField name={`${k}_start`} f={{ label: 'Giờ bắt đầu', type: 'time', value: m.start }} /><BizField name={`${k}_end`} f={{ label: 'Giờ kết thúc', type: 'time', value: m.end }} />
        </div>
        {k === 'online' ? <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="online_joinUrl" f={{ label: 'Link học (Zoom, Google Meet…)', value: m.joinUrl }} /><BizField name="online_passcode" f={{ label: 'Mật khẩu phòng học (nếu có)', value: m.passcode }} /></div> : <BizField name="offline_place" f={{ label: 'Địa chỉ phòng học', value: m.place }} />}
      </Card>
    );
  };
  return (
    <>
      <PageHeader me={me} slug="cai-dat-ly-thuyet" title="Lịch lý thuyết" pending={shell.pending} />
      <ActionForm action={saveTheoryConfigAction} submit="Lưu lịch lý thuyết" className="max-w-[1100px]">
        <fieldset disabled={dis} className="m-0 min-w-0 border-0 p-0">
          <Card className="mb-5">
            <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Lịch học lý thuyết cố định</h2>
            <p className="mb-4 mt-0 text-[13px] text-slate-500"><strong>Mỗi buổi lý thuyết là một buổi chung: tất cả học viên học chung với một giáo viên và một link học.</strong> Khi văn phòng duyệt lịch cho học viên, hệ thống tự xếp {g.sessions} buổi liên tiếp, mỗi tuần một buổi, theo thứ và giờ dưới đây. Đổi giờ, địa chỉ, link hoặc giáo viên sẽ áp dụng ngay cho các buổi chưa diễn ra.</p>
            <div className="grid gap-x-5 sm:grid-cols-3">
              <BizField name="sessions" f={{ label: 'Số buổi mỗi học viên', type: 'number', value: g.sessions }} />
              <BizField name="leadHours" f={{ label: 'Đăng ký sát giờ: cần trước giờ học tối thiểu (giờ)', type: 'number', value: g.leadHours }} />
              <div className="mb-4"><div className={lab}>Tự mở học sân thô/sa hình</div><p className="m-0 mt-1 text-[13px] text-slate-600">{g.earlyAfterDays ? `Sau ${g.earlyAfterDays} ngày kể từ buổi lý thuyết đầu.` : 'Chỉ sau khi xong lý thuyết.'} Chỉnh ở <strong>Cài đặt → Sân thô → Mốc nhắc việc cho n8n</strong> (một nơi duy nhất, dùng chung với việc mời học viên).</p></div>
              <div className="mb-4"><label htmlFor="teacherId" className={lab}>Giáo viên lý thuyết</label><select id="teacherId" name="teacherId" defaultValue={g.teacherId} className={select}><option value={0}>Tự chọn giáo viên lý thuyết đang làm việc{teacher && !g.teacherId ? ` (hiện: ${teacher.name})` : ''}</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.type ? ` · ${t.type}` : ''}</option>)}</select></div>
            </div>
            <p className="-mt-2 mb-3 text-xs text-slate-500">Ít hơn mức “cần trước giờ học” thì buổi đầu lùi sang tuần sau.</p>
            <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" value="1" defaultChecked={g.enabled} className="size-4 accent-brand" />Bật xếp lịch lý thuyết tự động</label>
            <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name="autoApprove" value="1" defaultChecked={g.autoApprove === true} className="size-4 accent-brand" />Tự xếp lịch ngay khi học viên chọn hình thức (bỏ qua bước duyệt của văn phòng; để tắt thì văn phòng duyệt ngày nào cũng được)</label>
            <p className="m-0 text-[13px] text-slate-500">Áp dụng cho hạng: {g.licenses.join(', ')}.{teacher ? '' : <strong> Chưa có giáo viên lý thuyết đang làm việc — các buổi sẽ chưa gán giáo viên.</strong>}</p>
          </Card>
          <Card className="mb-4"><h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học online 120 giờ tại trung tâm</h2>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Tài khoản và mật khẩu này nằm trong tin gửi link học online (tự gửi khi đã biết trường của học viên, hoặc khi bấm "Gửi link học và tài khoản" ở Tiến độ học). Mật khẩu chỉ gửi kèm khi bật &quot;Gửi kèm mật khẩu&quot; ở Cài đặt → Xếp lịch và tích hợp. Tin lịch lý thuyết không kèm link này. Tài khoản ghi "số CCCD" thì tin ghi &quot;số CCCD của bạn&quot; kèm 4 số cuối, không ghi đủ số.</p>
            <div className="grid gap-x-4 sm:grid-cols-3">
              <BizField name="lms_url" f={{ label: 'Link học online (học viên chưa chọn trường)', value: g.lms?.url ?? '' }} />
              <BizField name="lms_account" f={{ label: 'Tài khoản đăng nhập', value: g.lms?.account ?? '' }} />
              <BizField name="lms_password" f={{ label: 'Mật khẩu mặc định', value: g.lms?.password ?? '' }} />
            </div>
            <p className="mb-0 mt-1 text-[13px] text-slate-500">Học viên đã chọn trường trong hồ sơ nhận link của trường đó (Cài đặt → <a href="/admin/truong-dao-tao" className="font-semibold text-brand hover:underline">Trường đào tạo</a>). Tài khoản và mật khẩu ở đây dùng chung cho mọi trường.</p>
          </Card>
          {mode('online', 'Học online')}{mode('offline', 'Học trực tiếp')}
        </fieldset>
      </ActionForm>
    </>
  );
}
