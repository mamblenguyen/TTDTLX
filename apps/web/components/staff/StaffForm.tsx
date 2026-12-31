import { PasswordInput } from '@/components/ui/PasswordInput';
import { HangPicker } from '@/components/staff/HangPicker';
import { BizField } from '@/components/forms/BizForm';
import { DocIntake, type DocItem } from '@/components/documents/DocIntake';
import { isHiddenPage } from '@/lib/menu-data.ts';

export interface StaffFormData {
  me: number; revision: string; isSuper: boolean; branchOptions?: { id: number; name: string }[]; branchIds: number[]; modules: [string, string][]; docs: DocItem[];
  v: Record<string, any>;
}
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
const H = ({ children, hint }: { children: React.ReactNode; hint?: string }) => <><h3 className="mb-1.5 mt-5 text-base font-bold text-slate-800">{children}</h3>{hint ? <p className="mb-3 mt-0 text-[13px] text-slate-500">{hint}</p> : null}</>;
const Sel = ({ name, label, value, options, blank }: { name: string; label: string; value?: string; options: string[]; blank?: string }) => (
  <div className="mb-4"><label htmlFor={name} className={lab}>{label}</label><select id={name} name={name} defaultValue={value ?? ''} className={select}>{blank !== undefined ? <option value="">{blank}</option> : null}{options.map((o) => <option key={o}>{o}</option>)}</select></div>
);

/** Các ô của biểu mẫu tài khoản nhân sự (đặt trong <ActionForm encType="multipart/form-data">). Sửa chính mình: không bỏ được quyền cấp cao. */
export function StaffFields({ action, id, f }: { action: 'them' | 'sua'; id: number; f: StaffFormData }) {
  const v = f.v, selfEdit = action === 'sua' && id === f.me, perms: string[] = Array.isArray(v.perms) ? v.perms : [];
  return (
    <div className="max-w-[1100px]">
      <input type="hidden" name="staff_revision" value={f.revision} />
      <H>Thông tin cơ bản</H>
      <div className="grid gap-x-5 sm:grid-cols-2">
        <BizField name="ho_ten" f={{ label: 'Họ tên', required: true, value: v.name }} />
        <div className="mb-4"><label htmlFor="vai_tro" className={lab}>Vai trò</label><select id="vai_tro" name="vai_tro" defaultValue={v.role || 'giao_vien'} className={select}><option value="giao_vien">Giáo viên</option><option value="sap_lich">Sắp lịch</option><option value="admin">Quản trị viên</option></select></div>
      </div>
      {f.branchOptions?.length ? (
        <fieldset className="mb-4 rounded-lg border border-slate-200 px-3 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Chi nhánh làm việc</legend>
          <input type="hidden" name="chi_nhanh_submitted" value="1" />
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{f.branchOptions.map((b) => <label key={b.id} className="flex items-center gap-1.5"><input type="checkbox" name="chi_nhanh_ids[]" value={b.id} defaultChecked={f.branchIds.includes(b.id)} disabled={!f.isSuper} className="size-4 accent-brand" />{b.name}</label>)}</div>
          <p className="mb-0 mt-1.5 text-xs text-slate-500">Không tick chi nhánh nào = chi nhánh mặc định. Giáo viên chỉ ghi nhận nơi làm việc, không bị lọc dữ liệu theo chi nhánh.</p>
        </fieldset>
      ) : null}
      <div className="grid gap-x-5 sm:grid-cols-2">
        <BizField name="sdt" f={{ label: 'Số điện thoại', value: v.phone }} /><BizField name="email" f={{ label: 'Thư điện tử', value: v.email }} />
        <Sel name="loai_giao_vien" label="Phân loại giáo viên (Sắp lịch: chọn để được xếp dạy lái)" value={v.teacherType} blank="— Không áp dụng —" options={['Lý thuyết', 'Thực hành', 'Cả hai']} />
        <BizField name="hang_gplx" f={{ label: 'Hạng GPLX', value: v.license }} />
      </div>
      <input type="hidden" name="day_toi_submitted" value="1" />
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" name="day_toi" value="1" defaultChecked={v.eveningOk !== false} className="size-4 accent-brand" />Nhận dạy buổi tối (bỏ tick: hệ thống không tự xếp giáo viên này vào buổi từ 17h30; người sắp lịch vẫn xếp tay được)</label>

      <H>Tài khoản đăng nhập (không bắt buộc)</H>
      <div className="grid gap-x-5 sm:grid-cols-2">
        <BizField name="username" f={{ label: 'Tên đăng nhập', value: v.username }} />
        <div className="mb-4"><label htmlFor="password" className={lab}>Mật khẩu {action === 'sua' ? '(để trống nếu không đổi)' : '(từ 6 ký tự)'}</label><PasswordInput id="password" name="password" minLength={6} autoComplete="new-password" /></div>
      </div>

      <H hint="Tick “Đã nhận bản giấy” và nhập ngày nhận, số giấy tờ, ngày cấp, ngày hết hạn, nơi cấp để tra cứu. Có thể bổ sung scan sau; xác nhận hợp lệ được ghi riêng. Không bắt buộc khi tạo hồ sơ nhân viên.">Giấy tờ</H>
      <DocIntake docs={f.docs} />

      <details className="my-4 rounded-[10px] border border-slate-200 bg-slate-50 px-4"><summary className="cursor-pointer py-3.5 font-bold text-brand">Thông tin bổ sung (không bắt buộc)</summary>
        <HangPicker name="chuyen_mon" value={v.specialty} />
        <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="gp_day_so" f={{ label: 'Số giấy chứng nhận giáo viên dạy thực hành / tập huấn', value: v.permitNo }} /><BizField name="gp_day_han" f={{ label: 'Ngày hết hạn', type: 'date', value: v.permitExpiry }} /></div>
        <H hint="Dùng để rà soát hồ sơ giáo viên; tải bản scan văn bằng tại Kho hồ sơ số.">Tiêu chuẩn theo Nghị định 94/2026/NĐ-CP</H>
        <div className="grid gap-x-5 sm:grid-cols-2"><Sel name="trinh_do" label="Trình độ bằng tốt nghiệp" value={v.level} blank="— Chọn —" options={['Trung cấp', 'Cao đẳng', 'Đại học', 'Thạc sĩ', 'Tiến sĩ', 'Khác']} /><BizField name="chuyen_nganh" f={{ label: 'Chuyên ngành', value: v.major }} /></div>
        <BizField name="su_pham" f={{ label: 'Văn bằng / chứng chỉ nghiệp vụ sư phạm', value: v.pedagogy }} />
        <div className="mb-4"><label htmlFor="anh_dai_dien" className={lab}>Ảnh giáo viên</label><input id="anh_dai_dien" type="file" name="anh_dai_dien" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm" /></div>
        <H hint="Chức danh và bộ phận được quản lý riêng với quyền đăng nhập.">Hồ sơ công tác</H>
        <div className="grid gap-x-5 sm:grid-cols-2">
          <BizField name="staff_code" f={{ label: 'Mã nhân sự', value: v.staffCode }} /><BizField name="department" f={{ label: 'Bộ phận', value: v.department }} />
          <BizField name="job_title" f={{ label: 'Chức danh', value: v.jobTitle }} /><BizField name="license_no" f={{ label: 'Số GPLX', value: v.licenseNo }} />
          <BizField name="employment_start" f={{ label: 'Ngày bắt đầu', type: 'date', value: v.start }} /><BizField name="employment_end" f={{ label: 'Ngày kết thúc', type: 'date', value: v.end }} />
          <BizField name="license_expiry" f={{ label: 'Hạn GPLX', type: 'date', value: v.licenseExpiry }} /><Sel name="work_status" label="Trạng thái công tác" value={v.work || 'Đang làm việc'} options={['Đang làm việc', 'Tạm ngưng', 'Ngừng công tác']} />
        </div>
        <BizField name="staff_reason" f={{ label: 'Lý do thay đổi công tác / vai trò', type: 'textarea' }} />
      </details>

      <details className="my-4 rounded-[10px] border border-slate-200 bg-slate-50 px-4"><summary className="cursor-pointer py-3.5 font-bold text-brand">Phân quyền (chỉ Quản trị viên cấp cao thấy mục này)</summary>
        <label className="mb-1 flex items-start gap-2 text-sm"><input type="checkbox" name="super_admin" value="1" defaultChecked={!!v.superAdmin} disabled={selfEdit} className="mt-0.5 size-4 accent-brand" />Quản trị viên cấp cao (toàn quyền, có thể cấp/thu hồi quyền truy cập từng mục cho Quản trị viên khác)</label>
        {selfEdit ? <><p className="mb-3 mt-0 text-xs text-slate-500">Không thể tự bỏ quyền Quản trị viên cấp cao của chính mình ở đây — nhờ một Quản trị viên cấp cao khác thực hiện nếu cần.</p><input type="hidden" name="super_admin" value="1" /></> : null}
        <span className={`${lab} mt-3`}>Được truy cập các mục sau (áp dụng khi Vai trò = Quản trị viên, không phải cấp cao. Vai trò Sắp lịch: chỉ các mục xe — Danh sách xe, Chi phí xe, Bảo dưỡng, Thuê xe — cho người xếp xe, và mục Chỉnh điều kiện gửi tin Zalo; mục khác giữ như mặc định)</span>
        <p className="mb-2 mt-0 text-xs text-slate-500">Không chọn mục nào khi lưu = không được truy cập phân hệ nào. Tài khoản chưa cấu hình được áp dụng quyền mặc định. Các mục không chọn sẽ tự ẩn khỏi trình đơn và chặn truy cập trực tiếp.</p>
        <input type="hidden" name="module_quyen_submitted" value="1" />
        {f.modules.filter(([slug]) => isHiddenPage(slug) && perms.includes(slug)).map(([slug]) => <input key={slug} type="hidden" name="module_quyen[]" value={slug} />)}
        <div className="mb-3 grid gap-1.5 sm:grid-cols-2">{f.modules.filter(([slug]) => !isHiddenPage(slug)).map(([slug, label]) => <label key={slug} className="flex items-center gap-2 text-sm"><input type="checkbox" name="module_quyen[]" value={slug} defaultChecked={perms.includes(slug)} className="size-4 accent-brand" />{label}</label>)}</div>
      </details>
    </div>
  );
}
