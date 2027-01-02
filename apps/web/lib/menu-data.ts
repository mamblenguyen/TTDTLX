/** Menu và nhóm tab – danh sách trang theo vai trò. */

/** Trang tạm ẩn khỏi giao diện: menu, tab, nút, liên kết và truy cập trực tiếp. Dữ liệu và API giữ nguyên.
 *  Muốn hiện lại một trang: xóa tên trang khỏi danh sách này. (Nhóm chưa dùng: thuê xe, thu chi, tài sản/công nợ, hợp đồng và phụ lục, hồ sơ số, nhận xét học viên.) */
export const HIDDEN_PAGES = ['thu-chi', 'tai-san-cong-no', 'thue-xe', 'don-thue-xe', 'hop-dong', 'dieu-chinh-dao-tao', 'ho-so-so', 'nhan-xet'];
export const isHiddenPage = (slug: string) => HIDDEN_PAGES.includes(slug);

export interface NavItem { slug?: string; hub?: string; label: string; desc?: string; module?: boolean; superOnly?: boolean; /** Chỉ quản trị viên / Sắp lịch */ office?: boolean; /** Sắp lịch không thấy mục này (đã có Việc hôm nay) */ notScheduler?: boolean; /** Quản trị không thấy mục riêng (đã gộp vào mục khác) */ notAdmin?: boolean; /** Các trang khác làm mục này sáng lên */ withSlugs?: string[] }
export interface NavGroup { id?: string; label?: string; desc?: string; items: NavItem[] }

export const STUDENT_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] },
  { items: [{ slug: 'lich-ca-nhan', label: 'Lịch học của tôi' }] },
];
/** Mục phụ của học viên: hiện cạnh tên người dùng (không chiếm menu chính). */
/** Các bước xếp lịch theo thứ tự (hiện thành thanh bước trên đầu trang thay cho 5 nút riêng). */
export const SCHEDULE_STEPS: { slug: string; label: string }[] = [{ slug: 'duyet-ly-thuyet', label: 'Duyệt lý thuyết' }, { slug: 'hoc-som', label: 'Học sớm' }, { slug: 'xep-san-tho', label: 'Sân thô' }, { slug: 'xep-thuc-hanh', label: 'Thực hành' }, { slug: 'xep-ruoc', label: 'Xếp rước' }, { slug: 'ghep-ruoc-dat', label: 'Ghép rước DAT' }];
export const STUDENT_EXTRA_LINKS: { slug: string; label: string }[] = [{ slug: 'thanh-toan', label: 'Đóng học phí' }, { slug: 'yeu-cau', label: 'Đơn trực tuyến' }, { slug: 'tro-giup', label: 'Cài đặt & Trợ giúp' }];

/** Menu gọn: việc hằng ngày ở ngoài cùng; Học viên và Lịch là hub nhiều trang; phần còn lại gom vào Đào tạo / Hệ thống. */
export const STAFF_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan', notScheduler: true, withSlugs: ['viec-hom-nay'] }] },
  { items: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true, notAdmin: true }] },
  { items: [{ hub: 'hoc-vien', label: 'Học viên', desc: 'Hồ sơ · Tiến độ · Học phí · Chờ xếp · Lớp' }] },
  { items: [{ hub: 'lich', label: 'Lịch học', desc: 'Lịch · Điểm danh · Duyệt đơn' }] },
  { id: 'he-thong', label: 'Hệ thống', desc: 'Báo cáo, cài đặt, nhật ký và sao lưu dữ liệu.', items: [
    { hub: 'bao-cao', label: 'Báo cáo', desc: 'Thống kê · Báo cáo quản trị' },
    { hub: 'cai-dat', label: 'Cài đặt', desc: 'Thông báo · Giấy tờ · Lịch lý thuyết · Sân thô · Khóa học · Sát hạch · Xe tập lái · Tài khoản · Chi nhánh' },
    { hub: 'du-lieu', label: 'Dữ liệu', desc: 'Nhật ký hệ thống · Xuất dữ liệu / Sao lưu' },
  ] },
];
/** Trợ giúp của nhân viên: hiện cạnh tên người dùng. */
export const STAFF_EXTRA_LINKS: { slug: string; label: string }[] = [{ slug: 'tro-giup', label: 'Trợ giúp' }];

/** hidden: thuộc nhóm tab (để có thanh tab và quyền) nhưng không hiện thành nút trang con; chuyển qua lại ngay trong trang. adminOnly: Sắp lịch không thấy. */
export interface TabPage { slug: string; label: string; module?: boolean; office?: boolean; hidden?: boolean; adminOnly?: boolean; superOnly?: boolean; notScheduler?: boolean; perm?: string; args?: Record<string, string | number> }
export interface Tab { label: string; pages: TabPage[] }

export const TAB_GROUPS: Record<string, Tab[]> = {
  'hoc-vien': [
    { label: 'Học viên', pages: [{ slug: 'hoc-vien', label: 'Danh sách' }, { slug: 'tien-do', label: 'Tiến độ học' }, { slug: 'nhap-hoc-vien', label: 'Nhập nhiều học viên', office: true, adminOnly: true }, { slug: 'tinh-noi-o', label: 'Chưa xác nhận tỉnh nơi ở', office: true }, { slug: 'ghi-danh', label: 'Ghi danh / chuyển lớp', module: true }] },
    { label: 'Chờ xếp', pages: [{ slug: 'chay-tu-dong', label: 'Xếp lịch', office: true }, { slug: 'duyet-ly-thuyet', label: 'Duyệt lý thuyết', office: true, hidden: true }, { slug: 'hoc-som', label: 'Cho học sớm', office: true, hidden: true }, { slug: 'xep-san-tho', label: 'Chờ xếp sân thô', office: true, hidden: true }, { slug: 'xep-thuc-hanh', label: 'Chờ xếp thực hành', office: true, hidden: true }, { slug: 'xep-ruoc', label: 'Chờ xếp rước', office: true, hidden: true }, { slug: 'ghep-ruoc-dat', label: 'Ghép rước DAT', office: true, hidden: true }, { slug: 'bao-zalo', label: 'Cần báo Zalo', office: true }, { slug: 'tin-zalo', label: 'Tin Zalo tự động', office: true }] },
    { label: 'Lớp học', pages: [{ slug: 'lop-hoc', label: 'Lớp học', office: true }] },
    { label: 'Học phí', pages: [{ slug: 'hoc-phi', label: 'Học phí / Công nợ', module: true }] },
  ],
  lich: [
    { label: 'Lịch', pages: [{ slug: 'lich-tong', label: 'Lịch tổng', office: true, hidden: true }, { slug: 'lich-ca-nhan', label: 'Lịch' }] },
    { label: 'Điểm danh', pages: [{ slug: 'lich-hoc', label: 'Điểm danh', args: { bang: 1 } }, { slug: 'gio-day', label: 'Giờ dạy giáo viên' }, { slug: 'giao-vien-nghiep-vu', label: 'Lịch rảnh / đối soát giờ dạy', module: true }] },
    { label: 'Duyệt đơn', pages: [
      { slug: 'dang-ky-lich', label: 'Đăng ký lịch học', module: true, perm: 'lich-nghiep-vu' },
      { slug: 'xin-nghi', label: 'Xin nghỉ dạy' },
      { slug: 'lich-nghiep-vu', label: 'Học bù / đổi lịch / bảo lưu', module: true },
      { slug: 'yeu-cau', label: 'Đơn trực tuyến & xác nhận thanh toán' },
    ] },
  ],
  'cai-dat': [
    { label: 'Cài đặt', pages: [{ slug: 'cai-dat', label: 'Thông báo', module: true }, { slug: 'cai-dat-giay-to', label: 'Giấy tờ theo hạng', module: true, perm: 'cai-dat' }, { slug: 'cai-dat-ly-thuyet', label: 'Lịch lý thuyết', module: true, perm: 'cai-dat' }, { slug: 'cai-dat-san-tho', label: 'Xếp lịch và tích hợp', module: true, adminOnly: true, perm: 'cai-dat' }, { slug: 'truong-dao-tao', label: 'Trường đào tạo', module: true, adminOnly: true, perm: 'cai-dat' }] },
    { label: 'Khóa học', pages: [{ slug: 'noi-dung-website', label: 'Khóa học', module: true }] },
    { label: 'Sát hạch', pages: [{ slug: 'sat-hach', label: 'Sát hạch', module: true }] },
    { label: 'Xe tập lái', pages: [{ slug: 'xe-tap-lai', label: 'Danh sách xe', module: true }, { slug: 'chi-phi-xe', label: 'Chi phí xe', module: true }, { slug: 'bao-duong-xe', label: 'Bảo dưỡng', module: true }] },
    { label: 'Tài khoản', pages: [{ slug: 'nhan-vien', label: 'Nhân viên / Giáo viên', module: true }] },
    { label: 'Chi nhánh', pages: [{ slug: 'chi-nhanh', label: 'Chi nhánh', superOnly: true }] },
  ],
  'du-lieu': [
    { label: 'Nhật ký hệ thống', pages: [{ slug: 'nhat-ky', label: 'Nhật ký hệ thống', module: true }] },
    { label: 'Xuất dữ liệu / Sao lưu', pages: [{ slug: 'cong-cu', label: 'Xuất dữ liệu / Sao lưu', module: true }] },
  ],
  'tong-quan': [
    { label: 'Tổng quan', pages: [{ slug: 'dashboard', label: 'Tổng quan', notScheduler: true }] },
    { label: 'Việc hôm nay', pages: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true }] },
  ],
  'bao-cao': [
    { label: 'Báo cáo', pages: [{ slug: 'bao-cao', label: 'Thống kê', module: true }, { slug: 'bao-cao-quan-tri', label: 'Báo cáo quản trị', module: true, hidden: true }] },
  ],
};

/** biz_links(): nút phụ dưới tiêu đề trang (business-core.php). */
export const PAGE_LINKS: Record<string, Record<string, string>> = {
  'hoc-vien': { 'ghi-danh': 'Lần ghi danh / chuyển lớp' },
  'lich-hoc': { 'lich-nghiep-vu': 'Duyệt lịch / học bù' }, 'nhan-vien': { 'giao-vien-nghiep-vu': 'Lịch rảnh / đối soát giờ dạy' },
  'bao-cao': { 'bao-cao-quan-tri': 'Báo cáo quản trị' }, 'bao-cao-quan-tri': { 'bao-cao': 'Thống kê' },
};

/** router.php: các trang hợp lệ và giới hạn theo vai trò. */
export const ALLOWED_PAGES = ['quen-mat-khau', 'dang-nhap', 'dashboard', 'hoc-vien', 'lop-hoc', 'ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'dang-ky-lich', 'lich-tong', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'tep-ho-so', 'chon-ghi-danh',
  'lich-hoc', 'nhan-vien', 'xe-tap-lai', 'tien-do', 'hoc-phi', 'sat-hach', 'bao-cao', 'nhat-ky', 'hop-dong', 'ho-so-so', 'thong-bao', 'yeu-cau', 'thu-chi', 'chi-phi-xe', 'diem-danh-qr', 'cong-cu',
  'noi-dung-website', 'cai-dat', 'cai-dat-giay-to', 'cai-dat-ly-thuyet', 'cai-dat-san-tho', 'ly-thuyet', 'duyet-ly-thuyet', 'xac-nhan-ly-thuyet', 'dang-ky-san-tho', 'dang-ky-sa-hinh', 'dang-ky-dat', 'dang-ky-ghep-ruoc', 'chon-tiep', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'ghep-ruoc-dat', 'tinh-noi-o', 'chay-tu-dong', 'san-tho', 'dat-lai-du-lieu', 'gio-day', 'xin-nghi', 'thue-xe', 'nhan-xet', 'bao-duong-xe', 'lich-ca-nhan', 'thanh-toan', 'chi-nhanh', 'tro-giup', 'bao-zalo', 'viec-hom-nay', 'nhap-hoc-vien', 'dang-ky-hoc', 'truong-dao-tao', 'tin-zalo'];
export const SCHEDULER_PAGES = ['tro-giup', 'viec-hom-nay', 'nhap-hoc-vien', 'dashboard', 'dang-nhap', 'thong-bao', 'lich-ca-nhan', 'lich-hoc', 'hoc-vien', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'ghep-ruoc-dat', 'tinh-noi-o', 'chay-tu-dong', 'lop-hoc', 'tien-do', 'gio-day', 'dang-ky-lich', 'xin-nghi', 'lich-tong', 'chi-nhanh', 'bao-zalo', 'tin-zalo'];
export const STUDENT_PAGES = ['tro-giup', 'dashboard', 'dang-nhap', 'yeu-cau', 'thong-bao', 'diem-danh-qr', 'hop-dong', 'lich-ca-nhan', 'thanh-toan', 'tep-ho-so', 'chon-ghi-danh', 'ly-thuyet', 'san-tho'];
/** Các trang cần quyền module (nhân viên không phải Sắp lịch). */
export const MODULE_PAGES = ['ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'nhan-vien', 'xe-tap-lai', 'thue-xe', 'thu-chi', 'chi-phi-xe', 'hoc-phi', 'hop-dong', 'ho-so-so', 'sat-hach', 'bao-cao', 'nhat-ky', 'cong-cu', 'noi-dung-website', 'cai-dat', 'nhan-xet', 'bao-duong-xe'];
