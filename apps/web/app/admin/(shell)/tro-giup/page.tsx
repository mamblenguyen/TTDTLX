import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { DeviceSettings } from '@/components/pwa/DeviceSettings';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { changePasswordAction } from './actions';

export const metadata: Metadata = { title: 'Cài đặt & Trợ giúp' };
export const dynamic = 'force-dynamic';

const GUIDE: Record<string, [string, string][]> = {
  hoc_vien: [
    ['Xem lịch học hôm nay', 'Vào "Tổng quan": khung xanh trên cùng cho biết hôm nay có học không, mấy giờ, ở đâu, với giáo viên nào.'],
    ['Xin đổi giờ học', 'Bấm "Xin đổi giờ" ở Tổng quan, chọn ngày, chọn khung giờ còn trống rồi gửi. Giáo viên và quản lý duyệt, bạn nhận thông báo kết quả. Lịch cũ được giữ cho đến khi duyệt xong.'],
    ['Xem tiến độ học', 'Mục "Tiến độ học" ở Tổng quan: thanh phần trăm cho từng nội dung, kèm số giờ/km còn thiếu.'],
    ['Xem và đóng học phí', 'Công nợ hiển thị ở Tổng quan. Vào "Đóng học phí" để xem thông tin chuyển khoản.'],
    ['Nhận nhắc lịch trên điện thoại', 'Vào Cài đặt & Trợ giúp, bấm "🔔 Bật thông báo lịch học". Trên iPhone, cần cài ứng dụng lên màn hình chính trước (Chia sẻ → Thêm vào MH chính).'],
  ],
  giao_vien: [
    ['Xem việc hôm nay', 'Tổng quan: mỗi buổi dạy hôm nay là một thẻ lớn (giờ, lớp, số học viên, xe, địa điểm) với nút Điểm danh.'],
    ['Điểm danh nhanh', 'Sau khi buổi kết thúc, bấm "Điểm danh ngay". Mặc định "Có mặt"; chạm "Vắng" cho người vắng; chỉnh giờ/km bằng nút + / −; bấm Lưu ở đáy màn hình.'],
    ['Khi không có mạng', 'Vẫn điểm danh được: bản điểm danh được lưu tạm (mã hóa) trên máy và tự gửi khi có mạng. Bạn có thể rời trang. Thanh báo hiển thị số bản đang chờ.'],
    ['Xin nghỉ dạy', 'Thanh "Xin nghỉ dạy & lịch nghỉ" ở đầu trang. Người sắp lịch sẽ xử lý và bạn nhận thông báo.'],
    ['Nhận lịch dạy mới trên điện thoại', 'Vào Cài đặt & Trợ giúp rồi bấm "🔔 Bật thông báo lịch học".'],
  ],
  sap_lich: [
    ['Duyệt đề nghị của học viên', '"Đăng ký lịch học" → bảng "Hàng chờ duyệt" (cũ nhất ở trên). Lọc theo loại, tick nhiều đề nghị rồi duyệt/từ chối hàng loạt, hoặc "Xem & duyệt" từng đề nghị.'],
    ['Xếp lịch', 'Bấm + trên lịch hoặc "Xếp lịch". Chọn "Lặp hằng tuần" để tạo nhiều buổi một lần. Kéo thả để đổi ngày/giờ; hộp xác nhận tô nổi mốc thời gian mới.'],
    ['Khi bị trùng lịch', 'Hệ thống báo lý do và gợi ý ngay 3 khung giờ gần nhất còn trống và các giáo viên đang rảnh; bấm một gợi ý để áp dụng luôn.'],
    ['Cảnh báo sớm', 'Cuối Tổng quan: xe, giấy phép giáo viên, giấy khám học viên sắp hết hạn trong 30 ngày; buổi đã qua chưa điểm danh.'],
    ['Xem vì sao học viên chưa nhận tin Zalo', 'Mở hồ sơ học viên, xem khung "Tin Zalo": tin sắp gửi, tin đã gửi, và lý do từng loại tin chưa gửi.'],
    ['Tạm dừng tin Zalo của một học viên', 'Trong khung "Tin Zalo" bấm "Tạm dừng tin", chọn dừng 1 tuần, 1 tháng hoặc đến ngày nào, rồi bấm "Tạm dừng". Muốn gửi lại thì bấm "Bật lại tin".'],
    ['Chuyển học viên sang "Đang học"', 'Học viên → Chờ xếp → Tin Zalo tự động → "Cần chuyển Đang học": bấm nút bên cạnh tên học viên.'],
    ['Đổi điều kiện gửi tin Zalo', 'Học viên → Chờ xếp → Tin Zalo tự động: đọc điều kiện từng loại tin, bấm "Thay đổi" để sửa số ngày. Cần quản trị viên cấp quyền ở trang Nhân viên.'],
    ['Điều chỉnh giờ buổi đã điểm danh', 'Mở buổi → "Điều chỉnh giờ (có lý do)". Tick ô cập nhật giờ điểm danh nếu muốn tiến độ học viên đổi theo.'],
  ],
  admin: [
    ['Thông tin liên hệ & thông báo', 'Hệ thống → Cài đặt thông báo: nhập số điện thoại, Zalo, giờ làm việc; bật kênh đẩy trên ứng dụng, email, Zalo, SMS.'],
    ['Tin Zalo tự động', 'Học viên → Chờ xếp → Tin Zalo tự động: xem khi nào gửi tin gì, bật tắt và sửa số ngày. Muốn cho người sắp lịch tự chỉnh: Nhân viên → sửa tài khoản → Phân quyền → tick "Chỉnh điều kiện gửi tin Zalo".'],
    ['Quyền truy cập', 'Đào tạo → Nhân viên / Giáo viên: tạo tài khoản và cấp quyền theo từng mục.'],
    ['Xe và lịch học', 'Xe & thuê xe → Xe tập lái: có nút "Tắt lịch học" cho xe có thời gian dùng riêng.'],
  ],
};
const FAQ: [string, string][] = [
  ['Đổi mật khẩu như thế nào?', 'Vào Cài đặt & Trợ giúp, kéo xuống thẻ "Đổi mật khẩu", nhập mật khẩu hiện tại và mật khẩu mới (tối thiểu 6 ký tự). Sau khi đổi, các thiết bị khác đang đăng nhập phải đăng nhập lại.'],
  ['Tôi quên mật khẩu?', 'Học viên: ở trang đăng nhập bấm "Quên mật khẩu", nhập tên đăng nhập và số điện thoại đã đăng ký để nhận mã xác nhận. Giáo viên, nhân viên: liên hệ quản trị viên.'],
  ['Chữ nhỏ khó đọc?', 'Vào mục Cài đặt & Trợ giúp, dùng nút A− / A+ ở phần Cài đặt cá nhân để đổi cỡ chữ. Cài đặt này được nhớ trên máy của bạn.'],
  ['Cài ứng dụng như thế nào?', 'Chrome/Edge: bấm biểu tượng cài đặt ở thanh địa chỉ hoặc nút "Cài ứng dụng" ở Cài đặt cá nhân. iPhone (Safari): nút Chia sẻ → Thêm vào MH chính.'],
  ['Không nhận được thông báo?', 'Kiểm tra đã bấm "Bật thông báo lịch học" ở Cài đặt & Trợ giúp và trình duyệt chưa chặn thông báo cho trang này. Trên iPhone cần cài ứng dụng lên màn hình chính.'],
  ['Dữ liệu của tôi có an toàn khi dùng ứng dụng?', 'Ứng dụng không lưu trang hay dữ liệu cá nhân trên máy. Khi đăng xuất, mọi dữ liệu tạm đều bị xóa.'],
];
const link = 'font-semibold text-blue-700 hover:underline';

/** Cài đặt cá nhân (cỡ chữ, thông báo), đổi mật khẩu, liên hệ trung tâm, hướng dẫn theo vai trò và câu hỏi thường gặp. Mở cho mọi vai trò. */
export default async function HelpPage() {
  const { me, shell } = await requirePage('tro-giup', { allowStudent: true });
  const ct = ((await api<{ phone?: string; zalo?: string; hours?: string; address?: string }>('/contact')).data ?? {}) as { phone?: string; zalo?: string; hours?: string; address?: string };
  const guide = GUIDE[me.role] ?? GUIDE.admin;
  const lines = [
    ct.phone ? <p key="p" className="m-0">📞 <strong>Hotline:</strong> <a className={link} href={`tel:${ct.phone.replace(/[^0-9+]/g, '')}`}>{ct.phone}</a></p> : null,
    ct.zalo && /^https:\/\//.test(ct.zalo) ? <p key="z" className="m-0">💬 <strong>Zalo:</strong> <a className={link} href={ct.zalo} target="_blank" rel="noopener noreferrer">{ct.zalo}</a></p> : null,
    ct.hours ? <p key="h" className="m-0">🕘 <strong>Giờ làm việc:</strong> {ct.hours}</p> : null,
    ct.address ? <p key="a" className="m-0">📍 <strong>Địa chỉ:</strong> {ct.address} · <a className={link} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ct.address)}`} target="_blank" rel="noopener noreferrer">Xem bản đồ</a></p> : null,
  ].filter(Boolean);
  return (
    <>
      <PageHeader me={me} slug="tro-giup" title="Cài đặt & Trợ giúp" pending={shell.pending} />
      <Card className="mb-5">
        <h2 className="mb-3 mt-0 text-[17px] font-bold">Cài đặt cá nhân <small className="font-normal text-slate-500">(chỉ áp dụng trên máy này)</small></h2>
        <DeviceSettings />
      </Card>
      <Card className="mb-5" id="doi-mat-khau">
        <h2 className="mb-3 mt-0 text-[17px] font-bold">Đổi mật khẩu</h2>
        <ActionForm action={changePasswordAction} submit="Đổi mật khẩu" className="max-w-md">
          <Field label="Mật khẩu hiện tại" type="password" name="current_password" autoComplete="current-password" required />
          <Field label="Mật khẩu mới (tối thiểu 6 ký tự)" type="password" name="new_password" autoComplete="new-password" minLength={6} required />
          <Field label="Nhập lại mật khẩu mới" type="password" name="confirm_password" autoComplete="new-password" minLength={6} required />
          <p className="mb-2 mt-0 text-xs text-slate-500">Sau khi đổi, các thiết bị khác đang đăng nhập bằng tài khoản này phải đăng nhập lại. Thiết bị này giữ nguyên.</p>
        </ActionForm>
      </Card>
      <Card className="mb-5">
        <h2 className="mb-3 mt-0 text-[17px] font-bold">Liên hệ trung tâm</h2>
        {lines.length ? <div className="grid gap-1.5 text-sm">{lines}</div> : <p className="m-0 text-sm text-slate-600">Trung tâm chưa nhập thông tin liên hệ. Hãy hỏi trực tiếp giáo viên hoặc quản lý.</p>}
      </Card>
      <Card className="mb-5">
        <h2 className="mb-3 mt-0 text-[17px] font-bold">Hướng dẫn nhanh</h2>
        <ol className="m-0 grid gap-2 pl-5 text-sm">{guide.map(([t, d]) => <li key={t}><strong>{t}.</strong> {d}</li>)}</ol>
      </Card>
      <Card>
        <h2 className="mb-3 mt-0 text-[17px] font-bold">Câu hỏi thường gặp</h2>
        {FAQ.map(([q, a]) => <details key={q} className="border-t border-slate-100 py-2 first:border-t-0"><summary className="cursor-pointer text-sm font-semibold">{q}</summary><p className="mb-0 mt-1.5 text-sm text-slate-600">{a}</p></details>)}
      </Card>
    </>
  );
}
