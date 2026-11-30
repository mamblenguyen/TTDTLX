import { canAccess, AuthUser, isScheduler, isStudent, canOpenPage } from './access';

export interface MenuItem { slug: string; label: string; desc?: string; hub?: string; office?: boolean }
export interface MenuGroup { id?: string; label?: string; desc?: string; items: MenuItem[] }

/** Các nhóm tab trong từng mục (hub) – mỗi tab là một trang. */
export const TAB_GROUPS: Record<string, { label: string; pages: { slug: string; label: string; module?: string; office?: boolean }[] }[]> = {
  'hoc-vien': [
    { label: 'Danh sách học viên', pages: [{ slug: 'hoc-vien', label: 'Danh sách học viên' }] },
    { label: 'Ghi danh / chuyển lớp', pages: [{ slug: 'ghi-danh', label: 'Ghi danh / chuyển lớp', module: 'ghi-danh' }] },
    { label: 'Duyệt lịch lý thuyết', pages: [{ slug: 'duyet-ly-thuyet', label: 'Duyệt lịch lý thuyết', office: true }] },
    { label: 'Chờ xếp thực hành', pages: [{ slug: 'xep-thuc-hanh', label: 'Chờ xếp thực hành', office: true }] },
    { label: 'Chờ xếp rước', pages: [{ slug: 'xep-ruoc', label: 'Chờ xếp rước', office: true }] },
    { label: 'Nhập nhiều học viên', pages: [{ slug: 'nhap-hoc-vien', label: 'Nhập nhiều học viên', office: true }] },
  ],
  lich: [
    { label: 'Lịch tổng', pages: [{ slug: 'lich-tong', label: 'Lịch tổng', office: true }] },
    { label: 'Lịch tuần', pages: [{ slug: 'lich-ca-nhan', label: 'Lịch tuần' }] },
    { label: 'Điểm danh', pages: [{ slug: 'lich-hoc', label: 'Điểm danh' }] },
    { label: 'Giờ dạy giáo viên', pages: [{ slug: 'gio-day', label: 'Giờ dạy giáo viên' }] },
    { label: 'Xin nghỉ dạy', pages: [{ slug: 'xin-nghi', label: 'Xin nghỉ dạy' }] },
    { label: 'Báo khách qua Zalo', pages: [{ slug: 'bao-zalo', label: 'Báo khách qua Zalo', office: true }] },
    { label: 'Duyệt đơn', pages: [
      { slug: 'lich-nghiep-vu', label: 'Học bù / đổi lịch / bảo lưu', module: 'lich-nghiep-vu' },
      { slug: 'dang-ky-lich', label: 'Đăng ký lịch học', module: 'lich-nghiep-vu' },
      { slug: 'yeu-cau', label: 'Đơn trực tuyến & xác nhận thanh toán' },
    ] },
  ],
  xe: [
    { label: 'Danh sách xe', pages: [{ slug: 'xe-tap-lai', label: 'Danh sách xe', module: 'xe-tap-lai' }] },
    { label: 'Chi phí xe', pages: [{ slug: 'chi-phi-xe', label: 'Chi phí xe', module: 'chi-phi-xe' }] },
    { label: 'Bảo dưỡng', pages: [{ slug: 'bao-duong-xe', label: 'Bảo dưỡng', module: 'bao-duong-xe' }] },
  ],
  'thue-xe': [
    { label: 'Dịch vụ thuê xe', pages: [{ slug: 'thue-xe', label: 'Dịch vụ thuê xe', module: 'thue-xe' }] },
    { label: 'Đơn thuê xe', pages: [{ slug: 'don-thue-xe', label: 'Đơn thuê xe', module: 'don-thue-xe' }] },
  ],
  'cai-dat': [
    { label: 'Thông báo', pages: [{ slug: 'cai-dat', label: 'Thông báo', module: 'cai-dat' }] },
    { label: 'Giấy tờ theo hạng', pages: [{ slug: 'cai-dat-giay-to', label: 'Giấy tờ theo hạng', module: 'cai-dat' }] },
    { label: 'Lịch lý thuyết', pages: [{ slug: 'cai-dat-ly-thuyet', label: 'Lịch lý thuyết', module: 'cai-dat' }] },
  ],
  'bao-cao': [
    { label: 'Thống kê', pages: [{ slug: 'bao-cao', label: 'Thống kê', module: 'bao-cao' }] },
    { label: 'Báo cáo quản trị', pages: [{ slug: 'bao-cao-quan-tri', label: 'Báo cáo quản trị', module: 'bao-cao-quan-tri' }] },
  ],
};

const mod = (slug: string, label: string, desc: string): MenuItem => ({ slug, label, desc });
const hub = (h: string, label: string, desc: string): MenuItem => ({ slug: h, hub: h, label, desc });

const STAFF_GROUPS: MenuGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] },
  { items: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true }] },
  { id: 'dao-tao', label: 'Đào tạo', desc: 'Học viên, lớp học, giáo viên, hồ sơ số, tiến độ và kết quả sát hạch.', items: [
    hub('hoc-vien', 'Học viên', 'Hồ sơ học viên · Ghi danh / chuyển lớp'), mod('lop-hoc', 'Lớp học', 'Khóa, lớp và sĩ số'),
    mod('dieu-chinh-dao-tao', 'Phụ lục / điều chỉnh', 'Điều chỉnh đào tạo, hoàn tiền'), mod('tien-do', 'Tiến độ học', 'Theo dõi giờ học, km DAT'),
    mod('sat-hach', 'Sát hạch', 'Kỳ thi và kết quả'), mod('nhan-xet', 'Nhận xét học viên', 'Đánh giá sau buổi học'),
    mod('noi-dung-website', 'Khóa học', 'Nội dung khóa học trên website'), mod('nhan-vien', 'Nhân viên / Giáo viên', 'Tài khoản và phân quyền'),
    mod('ho-so-so', 'Kho hồ sơ số', 'Tệp hồ sơ đã số hóa') ] },
  { id: 'lich', label: 'Lịch học', desc: 'Lịch tuần, điểm danh, duyệt đơn và lịch rảnh giáo viên.', items: [
    hub('lich', 'Lịch học', 'Lịch tổng · Lịch tuần · Điểm danh · Duyệt đơn'), mod('giao-vien-nghiep-vu', 'Lịch rảnh / giờ dạy', 'Lịch rảnh, đối soát giờ dạy') ] },
  { id: 'tai-chinh', label: 'Tài chính', desc: 'Học phí, hợp đồng, thu chi và công nợ.', items: [
    mod('hoc-phi', 'Học phí / Công nợ', 'Thu học phí, phiếu thu'), mod('hop-dong', 'Hợp đồng đào tạo', 'Hợp đồng và phụ lục'),
    mod('thu-chi', 'Thu chi', 'Sổ thu chi của trung tâm'), mod('tai-san-cong-no', 'Tài sản / công nợ', 'Tài sản, phải thu phải trả') ] },
  { id: 'xe', label: 'Xe & thuê xe', desc: 'Xe tập lái, chi phí vận hành và dịch vụ thuê xe.', items: [
    hub('xe', 'Xe tập lái', 'Danh sách xe · Chi phí xe · Bảo dưỡng'), hub('thue-xe', 'Thuê xe', 'Dịch vụ thuê xe · Đơn thuê xe') ] },
  { id: 'he-thong', label: 'Hệ thống', desc: 'Thông báo, báo cáo, nhật ký và cài đặt.', items: [
    mod('thong-bao', 'Thông báo', 'Thông báo nội bộ'), hub('bao-cao', 'Báo cáo', 'Thống kê · Báo cáo quản trị'),
    mod('nhat-ky', 'Nhật ký hệ thống', 'Lịch sử thao tác'), mod('cong-cu', 'Xuất dữ liệu / Sao lưu', 'Xuất Excel, sao lưu dữ liệu'),
    hub('cai-dat', 'Cài đặt', 'Thông báo · Giấy tờ theo hạng · Lịch lý thuyết') ] },
];
const STUDENT_GROUPS: MenuGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] }, { items: [{ slug: 'lich-ca-nhan', label: 'Lịch học của tôi' }] }, { items: [{ slug: 'ly-thuyet', label: 'Lịch lý thuyết' }] },
  { items: [{ slug: 'yeu-cau', label: 'Đơn trực tuyến' }] }, { items: [{ slug: 'thong-bao', label: 'Thông báo' }] },
  { items: [{ slug: 'hop-dong', label: 'Hợp đồng của tôi' }] }, { items: [{ slug: 'thanh-toan', label: 'Đóng học phí' }] },
];

/** Tab hiển thị của một mục (đã lọc theo quyền). */
export function tabsFor(u: AuthUser, group: string) {
  const out: { label: string; pages: { slug: string; label: string }[] }[] = [];
  for (const tab of TAB_GROUPS[group] ?? []) {
    const pages = tab.pages.filter((p) => {
      if (isStudent(u)) return false;
      if (p.office && !(u.role === 'admin' || isScheduler(u))) return false;
      if (isScheduler(u)) return canOpenPage(u, p.slug);
      return !p.module || canAccess(u, p.module);
    });
    if (pages.length) out.push({ label: tab.label, pages: pages.map(({ slug, label }) => ({ slug, label })) });
  }
  return out;
}

/** Menu của người dùng: nhóm/mục đã lọc theo quyền, mục "hub" trỏ tới trang đầu tiên được phép. */
export function buildMenu(u: AuthUser): MenuGroup[] {
  if (isStudent(u)) return STUDENT_GROUPS;
  const groups: MenuGroup[] = [];
  for (const g of STAFF_GROUPS) {
    const items: MenuItem[] = [];
    for (const it of g.items) {
      if (it.hub) {
        const first = tabsFor(u, it.hub).flatMap((t) => t.pages)[0];
        if (first) items.push({ ...it, slug: first.slug });
      } else if (canOpenPage(u, it.slug) && !(it.office && !(u.role === 'admin' || isScheduler(u)))) items.push(it);
    }
    if (items.length) groups.push({ ...g, items });
  }
  return groups;
}
