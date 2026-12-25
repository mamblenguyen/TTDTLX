import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { PanelTabs } from '@/components/ui/PanelTabs';
import { ProgressAlertPreview } from '@/components/schedule/ProgressAlertPreview';
import { TestEnvCard } from '@/components/schedule/TestEnvCard';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { saveScheduleAction, saveSettingsAction, sendTestAction } from './actions';

export const metadata: Metadata = { title: 'Cài đặt thông báo' };

const TYPES: [string, string][] = [['debt', 'Nhắc học phí còn thiếu'], ['installment', 'Nhắc hạn đóng từng đợt'], ['schedule', 'Lịch học mới / đổi / hủy'], ['request', 'Đề nghị đặt/đổi giờ được duyệt, từ chối'], ['attendance', 'Điểm danh (có mặt / vắng)'], ['reminder', 'Nhắc lịch ngày mai'], ['payment', 'Ghi nhận thanh toán / phí khác'], ['feedback', 'Nhận xét của giáo viên'], ['training', 'Đề nghị đào tạo được duyệt']];
const WD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const CH: Record<string, string> = { zalo: 'Zalo', email: 'Thư điện tử', sms: 'SMS' };
type S = Record<string, any>;
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Nhóm cài đặt đóng/mở: ô trong nhóm đóng vẫn được lưu cùng biểu mẫu. */
const Section = ({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) => (
  <section className="mb-4 rounded-xl border border-slate-200 bg-white px-4 pb-1 pt-3"><h3 className="m-0 text-[15px] font-bold text-slate-800">{title}</h3>{hint ? <p className="mb-3 mt-1 text-[13px] text-slate-500">{hint}</p> : <div className="mb-3" />}{children}</section>
);
const Check = ({ name, checked, children }: { name: string; checked: boolean; children: ReactNode }) => <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" name={name} value="1" defaultChecked={checked} className="mt-0.5 size-4 accent-brand" /><span>{children}</span></label>;
const Types = ({ name, selected }: { name: string; selected: string[] }) => <div className="mb-1 grid gap-1 sm:grid-cols-2">{TYPES.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={k} defaultChecked={selected.includes(k)} className="size-4 accent-brand" />{l}</label>)}</div>;
const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-x-5 sm:grid-cols-2">{children}</div>;

/** Cài đặt thông báo: email, liên hệ, thông báo đẩy, Zalo, SMS, thanh toán; lịch gửi tự động; gửi thử và nhật ký gửi. */
export default async function SettingsPage() {
  const { me, shell } = await requirePage('cai-dat');
  const [r, log, zs, sch] = await Promise.all([api<S>('/notify-settings'), api<{ at: string; channel: string; status: string; target: string; text: string }[]>('/notify-log'), api<S>('/zalo-oa/status'), api<{ config?: S; labels?: Record<string, string> }>('/notify-schedule')]);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const s = r.data, v = (k: string) => s[k] ?? '', h = headers(), host = h.get('x-forwarded-host') || h.get('host') || 'localhost';
  const webhook = `${h.get('x-forwarded-proto') || (/^localhost|^127\./.test(host) ? 'http' : 'https')}://${host}/api/zalo-oa/webhook`;
  const list = (k: string, def = '') => String(s[k] || def).split(',').filter(Boolean), z = zs.status < 400 ? zs.data : null, g = sch.data?.config, L = sch.data?.labels ?? {};
  const T = (name: string, label: string, extra: { type?: 'text' | 'number' | 'date' | 'time'; value?: unknown } = {}) => <BizField name={name} f={{ label, type: extra.type ?? 'text', value: extra.value ?? v(name) }} />;
  const mark = (ok: boolean, label: string, todo: string) => <li key={label} className="flex items-start gap-2 text-sm"><Tag tone={ok ? 'ok' : 'warn'}>{ok ? 'Xong' : 'Chưa'}</Tag><span>{label}{ok ? '' : <em className="text-slate-500"> — {todo}</em>}</span></li>;
  const wd = (name: string, val: number) => <select name={name} defaultValue={val} className={sel}>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{WD[d]}</option>)}</select>;
  const row = (k: string, param: ReactNode) => <tr key={k} className="border-t border-slate-100"><td className="px-3 py-2.5"><label className="flex items-center gap-2"><input type="checkbox" name={`${k}_enabled`} value="1" defaultChecked={!!g?.[k].enabled} className="size-4 accent-brand" /><strong>{L[k] ?? k}</strong></label></td><td className="px-3 py-2.5"><input type="time" name={`${k}_time`} defaultValue={g?.[k].time} required className={sel} /></td><td className="px-3 py-2.5">{param}</td></tr>;
  const num = (name: string, val: unknown, min: number, max: number) => <input type="number" name={name} min={min} max={max} defaultValue={String(val)} className={`${sel} w-20`} />;


  const DEF: string = 'chung';
  const TABS = [
    { id: 'chung', label: <>Chung <Tag tone={s.outbound_send ? 'ok' : 'warn'}>{s.outbound_send ? 'Đang gửi' : 'Đã tắt gửi'}</Tag></> },
    { id: 'app', label: 'Thông báo đẩy' },
    { id: 'zalo', label: <>Zalo {z ? <Tag tone={z.ready ? 'ok' : 'warn'}>{z.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng'}</Tag> : null}</> },
    { id: 'email', label: 'Thư điện tử & SMS' },
    { id: 'pay', label: 'Thanh toán' },
    ...(g ? [{ id: 'lich', label: 'Lịch gửi tự động' }] : []),
    { id: 'thu', label: 'Gửi thử & nhật ký' },
  ];
  const SETTING_TABS = 'chung app zalo email pay';

  return (
    <>
      <PageHeader me={me} slug="cai-dat" title="Cài đặt thông báo" pending={shell.pending} />
      <PanelTabs tabs={TABS} initial={DEF} />
      <div data-panel={SETTING_TABS} hidden={!SETTING_TABS.split(' ').includes(DEF)}>
      <Card className="mb-5">
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Các tab Chung, Thông báo đẩy, Zalo, Thư điện tử & SMS và Thanh toán dùng chung một nút <strong>Lưu cài đặt</strong> ở cuối trang.</p>
        <ActionForm action={saveSettingsAction} submit="Lưu cài đặt" className="max-w-[1100px]">
<div data-panel="chung" hidden={DEF !== 'chung'}>
          <Section title={<>Gửi thông báo ra ngoài (Push, Email, SMS, Zalo) <Tag tone={s.outbound_send ? 'ok' : 'warn'}>{s.outbound_send ? 'Đang bật' : 'Đang tắt'}</Tag></>} hint="Công tắc tổng. Tắt thì hệ thống không gửi gì tới điện thoại, thư hay Zalo của người dùng (vẫn lưu thông báo trong ứng dụng). Máy chạy thử (local) nên để tắt vì dữ liệu sao từ server thật chứa thiết bị của người dùng thật.">
            {s.outbound_locked ? <p className="mb-3 text-sm text-slate-600">Đang bị khóa bởi biến môi trường <code>NOTIFY_SEND_ENABLED</code> của máy chủ ({s.outbound_send ? 'bật' : 'tắt'}). Muốn đổi, sửa biến này rồi khởi động lại.</p> : null}
            <label className="mb-3 flex items-start gap-2 text-sm"><input type="hidden" name="outbound_present" value="1" /><input type="checkbox" name="outbound_send" value="1" defaultChecked={!!s.outbound_send} disabled={!!s.outbound_locked} className="mt-0.5 size-4 accent-brand" /><span>Cho phép gửi thông báo ra ngoài từ máy chủ này{!s.outbound_locked ? <small className="block text-slate-500">Mặc định của máy này: {s.outbound_default ? 'bật (máy chủ thật)' : 'tắt (máy thử)'}. Công tắc chỉ có hiệu lực trên đúng máy chủ đã lưu.</small> : null}</span></label>
          </Section>
          <Section title="Thông tin liên hệ & trợ giúp" hint="Hiển thị cho học viên, giáo viên và người sắp lịch ở nút “Gọi trung tâm”, trang Trợ giúp và màn hình hướng dẫn.">
            <Grid>{T('contact_phone', 'Số điện thoại / hotline')}{T('contact_zalo', 'Liên kết Zalo (https://zalo.me/…)')}</Grid>
            {T('contact_center_name', 'Tên trung tâm (mở đầu tin báo Zalo)')}
            <Grid>{T('contact_hours', 'Giờ làm việc')}{T('contact_address', 'Địa chỉ trung tâm')}</Grid>
            <Grid>{T('contact_sa_hinh_place', 'Địa điểm học sa hình')}{T('contact_exam_place', 'Địa điểm thi sát hạch')}</Grid>
            {T('contact_zalo_oa', 'Link quan tâm Zalo OA (hiện ở cuối trang chọn lịch, xác nhận lý thuyết cho học viên chưa gắn Zalo; để trống = không hiện)')}
          </Section>
</div>
<div data-panel="app" hidden={DEF !== 'app'}>
          <Section title="Thông báo đẩy trên ứng dụng (miễn phí)" hint="Gửi thẳng tới điện thoại / máy tính đã cài ứng dụng và bấm “Bật thông báo lịch học” (cần HTTPS). Không tốn phí như Zalo ZNS hay SMS, nên có thể bật cho mọi loại tin.">
            <Check name="push_enabled" checked={!(s.push_enabled === 0 || s.push_enabled === '0')}>Bật thông báo đẩy</Check>
            <span className="mb-1.5 block text-[13px] font-bold text-slate-700">Loại thông báo gửi đẩy</span><Types name="push_types" selected={list('push_types')} />
            <p className="mb-0 mt-1 text-xs text-slate-500">Không tick loại nào = gửi mọi loại thông báo.</p>
          </Section>
</div>
<div data-panel="zalo" hidden={DEF !== 'zalo'}>
          {z ? (
            <Section title={<>Zalo OA: bảng kiểm cấu hình <Tag tone={z.ready ? 'ok' : 'warn'}>{z.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng'}</Tag></>}>
              <ul className="m-0 mb-2 grid list-none gap-1.5 p-0">
                {mark(z.token, 'Đã nhập Access token của OA', 'dán token ở phần Zalo bên dưới')}
                {mark(z.enabled, 'Đã bật tin tư vấn tự soạn (miễn phí cho học viên đã nhắn OA)', 'tích “Gửi tin tư vấn tự soạn” bên dưới')}
                {mark(z.secret, 'Đã nhập Khóa bí mật của OA (xác thực webhook)', 'nên nhập để chặn tin giả mạo')}
                {mark(z.events, `Đã nhận sự kiện từ Zalo${z.lastEvent ? ` (gần nhất ${z.lastEvent})` : ''}`, 'dán địa chỉ webhook vào ứng dụng Zalo, bật sự kiện follow và user_send_text, rồi nhắn thử 1 tin cho OA')}
              </ul>
              <p className="m-0 text-[13px] text-slate-500">Địa chỉ webhook: <strong>{webhook}</strong><br />{z.total} người đã nhắn OA, <strong>{z.linked}</strong> đã gắn hồ sơ, {z.unlinked} chưa gắn (gắn ở <a className="font-semibold text-brand hover:underline" href={adminUrl('bao-zalo')}>Báo khách qua Zalo</a>). Khung gửi tin tư vấn: {z.windowHours} giờ sau tin nhắn cuối của học viên.{z.noPhone ? <> Có <strong>{z.noPhone}</strong> học viên đang học chưa có số điện thoại nên không tự gắn được Zalo.</> : null}</p>
            </Section>
          ) : null}
          <Section title="Zalo — gửi theo số điện thoại học viên (ZNS)" hint="Hệ thống gửi tin qua Zalo Notification Service của Zalo Official Account theo số điện thoại trong hồ sơ. Cần OA đã bật ZNS, mẫu tin đã được Zalo duyệt có 3 tham số (họ tên, tiêu đề, nội dung) và access token của OA. Nội dung dài sẽ được cắt cho vừa giới hạn của mẫu.">
            <Check name="zalo_oa_enabled" checked={!!s.zalo_oa_enabled}>Bật gửi Zalo cho học viên</Check>
            <Check name="zalo_cs_enabled" checked={!!s.zalo_cs_enabled}>Gửi <strong>tin tư vấn tự soạn</strong> cho học viên đã nhắn tin với OA (không cần mẫu ZNS)<br /><small className="text-slate-500">Địa chỉ nhận sự kiện của Zalo (dán vào mục Webhook): <code>{webhook}</code>. Đăng ký sự kiện follow và user_send_text.</small></Check>
            <Grid>{T('zalo_oa_secret', 'Khóa bí mật của OA (xác thực webhook)')}{T('zalo_cs_hours', 'Khung gửi sau lần nhắn gần nhất (giờ)', { type: 'number', value: v('zalo_cs_hours') || 24 })}</Grid>
            <Grid>{T('zalo_oa_token', 'Access token của OA')}{T('zalo_template_id', 'Template ID (mẫu tin ZNS đã duyệt)')}</Grid>
            {T('zalo_templates', 'Mẫu tin riêng theo loại thông báo (tùy chọn, vd debt=111111, schedule=222222)')}
            <Grid>{T('zalo_param_name', 'Tên tham số: họ tên')}{T('zalo_param_title', 'Tên tham số: tiêu đề')}{T('zalo_param_content', 'Tên tham số: nội dung')}</Grid>
            <details className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4"><summary className="cursor-pointer py-3 font-bold text-brand">Tự làm mới token (khuyến nghị): App ID, Secret, Refresh token</summary>
              <Grid>{T('zalo_app_id', 'App ID')}{T('zalo_app_secret', 'App Secret')}</Grid>{T('zalo_refresh_token', 'Refresh token')}</details>
            <Check name="zalo_dev_mode" checked={!!s.zalo_dev_mode}>Chế độ thử (development): chỉ gửi tới số điện thoại đã đăng ký thử với Zalo</Check>
            <span className="mb-1.5 block text-[13px] font-bold text-slate-700">Loại thông báo gửi qua Zalo</span><Types name="zalo_types" selected={list('zalo_types', 'debt,schedule')} />
            <p className="mb-0 mt-1 text-xs text-slate-500">Không tick loại nào = gửi mọi loại thông báo.</p>
          </Section>
</div>
<div data-panel="email" hidden={DEF !== 'email'}>
          <Section title="Thư điện tử (SMTP)">
            <Check name="email_enabled" checked={!!s.email_enabled}>Bật gửi Thư điện tử thông báo</Check>
            <Check name="email_delivery_verified" checked={!!s.email_delivery_verified}>Tôi đã kiểm tra Thư điện tử/SMTP gửi thành công<br /><small className="text-slate-500">Chỉ bật ô này sau khi xử lý lỗi tiện ích gửi thư SMTP. Nếu chưa bật, thông báo vẫn lưu trong hệ thống nhưng không gọi dịch vụ Thư điện tử, nên không làm lỗi thao tác lưu.</small></Check>
            {T('admin_email', 'Thư điện tử nhận cảnh báo chung (Quản trị viên)')}
          </Section>
          <Section title="Loại thông báo gửi qua thư điện tử">
            <span className="mb-1.5 mt-3 block text-[13px] font-bold text-slate-700">Loại thông báo gửi qua Thư điện tử</span><Types name="email_types" selected={list('email_types')} />
            <p className="mb-0 mt-1 text-xs text-slate-500">Không tick loại nào = gửi mọi loại thông báo.</p>
          </Section>
          <Section title="SMS (eSMS.vn)" hint="Chưa có tài khoản eSMS.vn thì để trống — hệ thống chỉ ghi thông báo, không gửi SMS ra ngoài.">
            <Check name="sms_enabled" checked={!!s.sms_enabled}>Bật gửi SMS</Check>
            <Grid>{T('sms_api_key', 'API Key')}{T('sms_api_secret', 'Secret Key')}</Grid>{T('sms_brandname', 'Brandname (nếu có)')}
          </Section>
</div>
<div data-panel="pay" hidden={DEF !== 'pay'}>
          <Section title="Thanh toán trực tuyến" hint="Lưu sẵn thông tin tích hợp. Chức năng tạo giao dịch chỉ được bật sau khi trung tâm cung cấp và kiểm tra API chính thức.">
            <Grid>{T('vietqr_bank', 'VietQR — ngân hàng')}{T('vietqr_account', 'Số tài khoản')}</Grid>{T('vietqr_account_name', 'Chủ tài khoản VietQR')}
            <Grid>{T('momo_partner_code', 'MoMo Partner Code')}{T('momo_access_key', 'MoMo Access Key')}</Grid>{T('momo_secret_key', 'MoMo Secret Key')}
            <Grid>{T('zalopay_app_id', 'ZaloPay App ID')}{T('zalopay_key1', 'ZaloPay Key 1')}</Grid>{T('zalopay_key2', 'ZaloPay Key 2')}
          </Section>
</div>
        </ActionForm>
      </Card>
      </div>

      <div data-panel="lich" hidden={DEF !== 'lich'}>
      <TestEnvCard />
      <p className="mb-4 mt-0 text-[13px] text-slate-600">Bật/tắt từng loại tin Zalo qua n8n và kênh gửi (OA, ZBS): <a href={adminUrl('cai-dat-san-tho', { tab: 'n8n' })} className="font-semibold text-brand underline">Cài đặt tin Zalo qua n8n</a>.</p>
      {g ? (
        <Card className="mb-5">
          <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Lịch gửi thông báo tự động</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn giờ gửi và thời gian báo cho từng loại. Có hiệu lực ngay, không cần khởi động lại. Giờ theo giờ Việt Nam. Bỏ tick để tắt hẳn loại đó.</p>
          <ActionForm action={saveScheduleAction} submit="Lưu lịch gửi">
            <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="rtable w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Loại thông báo</th><th className="px-3 py-2.5">Giờ gửi</th><th className="px-3 py-2.5">Thời gian báo</th></tr></thead>
              <tbody>
                {row('classReminder', <>Báo trước {num('classReminder_daysBefore', g.classReminder.daysBefore, 0, 14)} ngày <small className="text-slate-500">(0 = gửi ngay trong ngày học; 1 = hôm trước)</small></>)}
                {row('theoryApproval', <>Vào {wd('theoryApproval_weekday', g.theoryApproval.weekday)} hằng tuần <small className="text-slate-500">(nhắc văn phòng duyệt lịch lý thuyết)</small></>)}
                {g.practiceReady ? row('practiceReady', <small className="text-slate-500">Mỗi ngày kiểm tra học viên vừa xong chuỗi lý thuyết: báo học viên phần thực hành còn thiếu và báo người sắp lịch (mỗi học viên một lần)</small>) : null}
                {row('debt', <>Vào {wd('debt_weekday', g.debt.weekday)} hằng tuần</>)}
                {row('installment', <>Mốc ngày so với hạn: <input name="installment_marks" defaultValue={(g.installment.marks as number[]).join(', ')} className={`${sel} w-36`} /> <small className="text-slate-500">(dương = trước hạn, 0 = đúng hạn, âm = trễ; vd 3, 0, -1, -7)</small></>)}
                {row('expiry', <>Cảnh báo trước {num('expiry_withinDays', g.expiry.withinDays, 1, 365)} ngày</>)}
                {g.progressAlert ? row('progressAlert', <span className="block space-y-1 text-[13px]">
                  <span className="block">Báo khi: vắng {num('progressAlert_vangLienTiep', g.progressAlert.vangLienTiep, 1, 6)} buổi lý thuyết liên tiếp · xong lý thuyết quá {num('progressAlert_choThucHanhDays', g.progressAlert.choThucHanhDays, 1, 90)} ngày chưa có lịch thực hành · {num('progressAlert_lauKhongHocDays', g.progressAlert.lauKhongHocDays, 3, 180)} ngày không học buổi nào · chưa đủ giờ treo giờ sau {num('progressAlert_treoGioDays', g.progressAlert.treoGioDays, 1, 365)} ngày · khóa kết thúc trong {num('progressAlert_hetKhoaDays', g.progressAlert.hetKhoaDays, 1, 90)} ngày mà còn thiếu nội dung</span>
                  <span className="block">Báo lại sau {num('progressAlert_lapLaiDays', g.progressAlert.lapLaiDays, 1, 60)} ngày nếu vẫn chậm. Báo:
                    <label className="ml-2 inline-flex items-center gap-1"><input type="checkbox" name="progressAlert_baoHocVien" value="1" defaultChecked={!!g.progressAlert.baoHocVien} className="size-4 accent-brand" />học viên</label>
                    <label className="ml-2 inline-flex items-center gap-1"><input type="checkbox" name="progressAlert_baoNhanVien" value="1" defaultChecked={!!g.progressAlert.baoNhanVien} className="size-4 accent-brand" />người phụ trách (chưa có thì báo quản trị)</label></span>
                  <span className="block">Báo nhân viên thêm qua Zalo: <select name="progressAlert_zaloNhanVien" defaultValue={g.progressAlert.zaloNhanVien} className={sel}><option value="tat">Tắt (chỉ trong ứng dụng)</option><option value="tung_nguoi">Nhóm Zalo: mỗi người phụ trách một tin</option><option value="tong">Nhóm Zalo: một tin tổng hợp mỗi ngày</option></select> <small className="text-slate-500">(n8n đăng vào nhóm; cần bật "người phụ trách" ở trên)</small></span>
                  <span className="block">Tên hoặc mã nhóm Zalo nhân viên: <input name="progressAlert_zaloNhom" defaultValue={g.progressAlert.zaloNhom ?? ''} maxLength={100} placeholder="vd: Nhóm xếp lịch" className={`${sel} w-56`} /> <small className="text-slate-500">(chỉ ghi nhớ và gửi kèm cho n8n; n8n quyết định đăng vào nhóm nào)</small></span>
                  <span className="block">Chỉ áp cho hồ sơ: <input name="progressAlert_chiHoSo" defaultValue={g.progressAlert.chiHoSo ?? ''} placeholder="mã hv_id, cách nhau dấu phẩy" className={`${sel} w-64`} /> <small className="text-slate-500">(để thử: chỉ các hồ sơ này được kiểm tra và báo; để trống = mọi học viên)</small></span>
                  <small className="block text-slate-500">Mặc định TẮT. Nên bấm "Xem trước" bên dưới để biết sẽ báo cho ai trước khi bật.</small></span>) : null}
              </tbody>
            </table></div>
            {g.progressAlert ? <ProgressAlertPreview chiHoSo={g.progressAlert.chiHoSo ?? ''} /> : null}
          </ActionForm>
        </Card>
      ) : null}
      </div>

      <div data-panel="thu" hidden={DEF !== 'thu'}>
      <Card className="mb-5">
        <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Gửi thử</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Lưu cài đặt trước, rồi gửi thử tới số điện thoại / email của bạn để kiểm tra kênh đã chạy đúng.</p>
        <ActionForm action={sendTestAction} submit="Gửi thử">
          <Grid>
            <div className="mb-4"><label htmlFor="test-ch" className="mb-1.5 block text-[13px] font-bold text-slate-700">Kênh</label><select id="test-ch" name="channel" className={`${sel} w-full`}><option value="zalo">Zalo (nhập số điện thoại)</option><option value="email">Thư điện tử (nhập email)</option><option value="sms">SMS (nhập số điện thoại)</option></select></div>
            <BizField name="to" f={{ label: 'Số điện thoại / email nhận', required: true }} />
          </Grid>
        </ActionForm>
      </Card>

      <Card>
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">30 lần gửi gần nhất (Zalo / Thư điện tử / SMS)</h2>
        {(log.data ?? []).length ? (
          <ul className="m-0 grid list-none gap-2 p-0 text-sm">{(log.data ?? []).map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 first:border-t-0 first:pt-0">
              <span className="text-xs text-slate-500">{x.at}</span><strong>{CH[x.channel] ?? x.channel}</strong><Tag tone={x.status === 'sent' ? 'ok' : 'bad'}>{x.status === 'sent' ? 'Đã gửi' : 'Lỗi'}</Tag><span className="text-slate-600">{x.target}</span><span className="min-w-0 flex-1 basis-60 text-slate-500">{x.text}</span>
            </li>
          ))}</ul>
        ) : <p className="m-0 text-sm text-slate-500">Chưa có lần gửi nào.</p>}
      </Card>
      </div>
    </>
  );
}
