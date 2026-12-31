import { canAccess, AuthUser, isScheduler, isStudent, canOpenPage } from './access';

export interface MenuItem { slug: string; label: string; desc?: string; hub?: string; office?: boolean; notScheduler?: boolean }
export interface MenuGroup { id?: string; label?: string; desc?: string; items: MenuItem[] }

/** Các nhóm tab trong từng mục (hub) – mỗi tab là một trang. */
export const TAB_GROUPS: Record<string, { label: string; pages: { slug: string; label: string; module?: string; office?: boolean; adminOnly?: boolean }[] }[]> = {
  'hoc-vien': [
    { label: 'Học viên', pages: [{ slug: 'hoc-vien', label: 'Danh sách' }, { slug: 'nhap-hoc-vien', label: 'Nhập nhiều học viên', office: true, adminOnly: true }, { slug: 'tinh-noi-o', label: 'Chưa xác nhận tỉnh nơi ở', office: true }, { slug: 'ghi-danh', label: 'Ghi danh / chuyển lớp', module: 'ghi-danh' }] },
    { label: 'Chờ xếp', pages: [{ slug: 'chay-tu-dong', label: 'Chạy tự động toàn bộ', office: true }, { slug: 'duyet-ly-thuyet', label: 'Duyệt lý thuyết', office: true }, { slug: 'hoc-som', label: 'Cho học sớm', office: true }, { slug: 'xep-san-tho', label: 'Chờ xếp sân thô', office: true }, { slug: 'xep-thuc-hanh', label: 'Chờ xếp thực hành', office: true }, { slug: 'xep-ruoc', label: 'Chờ xếp rước', office: true }, { slug: 'bao-zalo', label: 'Cần báo Zalo', office: true }, { slug: 'tin-zalo', label: 'Tin Zalo tự động', office: true }] },
    { label: 'Tiến độ và lớp', pages: [{ slug: 'tien-do', label: 'Tiến độ học' }, { slug: 'lop-hoc', label: 'Lớp học', adminOnly: true }] },
  ],
  lich: [
    { label: 'Lịch', pages: [{ slug: 'lich-tong', label: 'Lịch tổng', office: true }, { slug: 'lich-ca-nhan', label: 'Lịch' }] },
    { label: 'Điểm danh', pages: [{ slug: 'lich-hoc', label: 'Điểm danh' }, { slug: 'gio-day', label: 'Giờ dạy giáo viên' }, { slug: 'giao-vien-nghiep-vu', label: 'Lịch rảnh / đối soát giờ dạy', module: 'giao-vien-nghiep-vu' }] },
    { label: 'Duyệt đơn', pages: [
      { slug: 'dang-ky-lich', label: 'Đăng ký lịch học', module: 'lich-nghiep-vu' },
      { slug: 'xin-nghi', label: 'Xin nghỉ dạy' },
      { slug: 'lich-nghiep-vu', label: 'Học bù / đổi lịch / bảo lưu', module: 'lich-nghiep-vu' },
      { slug: 'yeu-cau', label: 'Đơn trực tuyến & xác nhận thanh toán' },
    ] },
  ],
  xe: [
    { label: 'Xe tập lái', pages: [{ slug: 'xe-tap-lai', label: 'Danh sách xe', module: 'xe-tap-lai' }, { slug: 'chi-phi-xe', label: 'Chi phí xe', module: 'chi-phi-xe' }, { slug: 'bao-duong-xe', label: 'Bảo dưỡng', module: 'bao-duong-xe' }] },
  ],
  'thue-xe': [
    { label: 'Thuê xe', pages: [{ slug: 'thue-xe', label: 'Dịch vụ thuê xe', module: 'thue-xe' }, { slug: 'don-thue-xe', label: 'Đơn thuê xe', module: 'don-thue-xe' }] },
  ],
  'cai-dat': [
    { label: 'Cài đặt', pages: [{ slug: 'cai-dat', label: 'Thông báo', module: 'cai-dat' }, { slug: 'cai-dat-giay-to', label: 'Giấy tờ theo hạng', module: 'cai-dat' }, { slug: 'cai-dat-ly-thuyet', label: 'Lịch lý thuyết', module: 'cai-dat' }, { slug: 'truong-dao-tao', label: 'Trường đào tạo', module: 'cai-dat', adminOnly: true }] },
  ],
  'bao-cao': [
    { label: 'Báo cáo', pages: [{ slug: 'bao-cao', label: 'Thống kê', module: 'bao-cao' }, { slug: 'bao-cao-quan-tri', label: 'Báo cáo quản trị', module: 'bao-cao-quan-tri' }] },
  ],
};

const mod = (slug: string, label: string, desc: string): MenuItem => ({ slug, label, desc });
const hub = (h: string, label: string, desc: string): MenuItem => ({ slug: h, hub: h, label, desc });

const STAFF_GROUPS: MenuGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan', notScheduler: true }] },
  { items: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true }] },
  { items: [hub('hoc-vien', 'Học viên', 'Hồ sơ · Chờ xếp · Tiến độ và lớp')] },
  { items: [hub('lich', 'Lịch học', 'Lịch · Điểm danh · Duyệt đơn')] },
  { id: 'dao-tao', label: 'Đào tạo', desc: 'Khóa học, sát hạch, giáo viên và xe tập lái.', items: [
    mod('noi-dung-website', 'Khóa học', 'Nội dung khóa học'), mod('sat-hach', 'Sát hạch', 'Kỳ thi và kết quả'), mod('nhan-vien', 'Nhân viên / Giáo viên', 'Tài khoản và phân quyền'),
    hub('xe', 'Xe tập lái', 'Danh sách xe · Chi phí · Bảo dưỡng'), hub('thue-xe', 'Thuê xe', 'Dịch vụ thuê xe · Đơn thuê xe'),
    mod('dieu-chinh-dao-tao', 'Phụ lục / điều chỉnh', 'Điều chỉnh đào tạo, hoàn tiền'), mod('nhan-xet', 'Nhận xét học viên', 'Đánh giá sau buổi học'), mod('ho-so-so', 'Kho hồ sơ số', 'Tệp hồ sơ đã số hóa') ] },
  { id: 'tai-chinh', label: 'Tài chính', desc: 'Học phí, hợp đồng, thu chi và công nợ.', items: [
    mod('hoc-phi', 'Học phí / Công nợ', 'Thu học phí, phiếu thu'), mod('hop-dong', 'Hợp đồng đào tạo', 'Hợp đồng và phụ lục'),
    mod('thu-chi', 'Thu chi', 'Sổ thu chi của trung tâm'), mod('tai-san-cong-no', 'Tài sản / công nợ', 'Tài sản, phải thu phải trả') ] },
  { items: [mod('thong-bao', 'Thông báo', 'Thông báo nội bộ')] },
  { id: 'he-thong', label: 'Hệ thống', desc: 'Báo cáo, cài đặt, nhật ký và sao lưu.', items: [
    hub('bao-cao', 'Báo cáo', 'Thống kê · Báo cáo quản trị'), hub('cai-dat', 'Cài đặt', 'Thông báo · Giấy tờ theo hạng · Lịch lý thuyết · Trường đào tạo'),
    mod('nhat-ky', 'Nhật ký hệ thống', 'Lịch sử thao tác'), mod('cong-cu', 'Xuất dữ liệu / Sao lưu', 'Xuất Excel, sao lưu dữ liệu') ] },
];
const STUDENT_GROUPS: MenuGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] }, { items: [{ slug: 'lich-ca-nhan', label: 'Lịch học của tôi' }] },
  { items: [{ slug: 'thong-bao', label: 'Thông báo' }] },
  { items: [{ slug: 'thanh-toan', label: 'Đóng học phí' }] },
];

/** Tab hiển thị của một mục (đã lọc theo quyền). */
export function tabsFor(u: AuthUser, group: string) {
  const out: { label: string; pages: { slug: string; label: string }[] }[] = [];
  for (const tab of TAB_GROUPS[group] ?? []) {
    const pages = tab.pages.filter((p) => {
      if (isStudent(u)) return false;
      if (p.office && !(u.role === 'admin' || isScheduler(u))) return false;
      if (p.adminOnly && u.role !== 'admin') return false;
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
        const pages = tabsFor(u, it.hub).flatMap((t) => t.pages);
        const first = (it.hub === 'lich' && u.role === 'admin' ? pages.find((p) => p.slug === 'lich-ca-nhan') : null) ?? pages[0];   // quản trị vào Lịch là mở Lịch tuần
        if (first) items.push({ ...it, slug: first.slug });
      } else if (canOpenPage(u, it.slug) && !(it.office && !(u.role === 'admin' || isScheduler(u))) && !(it.notScheduler && isScheduler(u))) items.push(it);
    }
    if (items.length) groups.push({ ...g, items });
  }
  return groups;
}
