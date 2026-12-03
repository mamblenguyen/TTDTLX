/** Menu và nhóm tab – danh sách trang theo vai trò. */

/** Trang tạm ẩn khỏi giao diện: menu, tab, nút, liên kết và truy cập trực tiếp. Dữ liệu và API giữ nguyên.
 *  Muốn hiện lại một trang: xóa tên trang khỏi danh sách này. (Nhóm chưa dùng: thuê xe, thu chi, tài sản/công nợ, hợp đồng và phụ lục, hồ sơ số, nhận xét học viên.) */
export const HIDDEN_PAGES = ['thu-chi', 'tai-san-cong-no', 'thue-xe', 'don-thue-xe', 'hop-dong', 'dieu-chinh-dao-tao', 'ho-so-so', 'nhan-xet'];
export const isHiddenPage = (slug: string) => HIDDEN_PAGES.includes(slug);

export interface NavItem { slug?: string; hub?: string; label: string; desc?: string; module?: boolean; superOnly?: boolean; /** Chỉ quản trị viên / Sắp lịch */ office?: boolean; /** Sắp lịch không thấy mục này (đã có Việc hôm nay) */ notScheduler?: boolean }
export interface NavGroup { id?: string; label?: string; desc?: string; items: NavItem[] }

export const STUDENT_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] },
  { items: [{ slug: 'lich-ca-nhan', label: 'Lịch học của tôi' }] },
  { items: [{ slug: 'thong-bao', label: 'Thông báo' }] },
  { items: [{ slug: 'thanh-toan', label: 'Đóng học phí' }] },
];
/** Mục phụ của học viên: hiện cạnh tên người dùng (không chiếm menu chính). */
export const STUDENT_EXTRA_LINKS: { slug: string; label: string }[] = [{ slug: 'yeu-cau', label: 'Đơn trực tuyến' }, { slug: 'tro-giup', label: 'Cài đặt & Trợ giúp' }];

/** Menu gọn: việc hằng ngày ở ngoài cùng; Học viên và Lịch là hub nhiều trang; phần còn lại gom vào Đào tạo / Hệ thống. */
export const STAFF_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan', notScheduler: true }] },
  { items: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true }] },
  { items: [{ hub: 'hoc-vien', label: 'Học viên', desc: 'Hồ sơ · Chờ xếp · Tiến độ và lớp' }] },
  { items: [{ hub: 'lich', label: 'Lịch học', desc: 'Lịch · Điểm danh · Duyệt đơn' }] },
  { id: 'dao-tao', label: 'Đào tạo', desc: 'Khóa học, sát hạch, giáo viên và xe tập lái.', items: [
    { slug: 'noi-dung-website', label: 'Khóa học', desc: 'Giá, hạng, nội dung học và giấy tờ của khóa học', module: true },
    { slug: 'sat-hach', label: 'Sát hạch', desc: 'Kỳ thi và kết quả', module: true },
    { slug: 'nhan-vien', label: 'Nhân viên / Giáo viên', desc: 'Tài khoản và phân quyền', module: true },
    { hub: 'xe', label: 'Xe tập lái', desc: 'Danh sách xe · Chi phí · Bảo dưỡng' },
    { hub: 'thue-xe', label: 'Thuê xe', desc: 'Dịch vụ thuê xe · Đơn thuê xe' },
    { slug: 'dieu-chinh-dao-tao', label: 'Phụ lục / điều chỉnh', desc: 'Điều chỉnh đào tạo, hoàn tiền', module: true },
    { slug: 'nhan-xet', label: 'Nhận xét học viên', desc: 'Đánh giá sau buổi học', module: true },
    { slug: 'ho-so-so', label: 'Kho hồ sơ số', desc: 'Tệp hồ sơ đã số hóa', module: true },
  ] },
  { id: 'tai-chinh', label: 'Tài chính', desc: 'Học phí và công nợ của học viên.', items: [
    { slug: 'hoc-phi', label: 'Học phí / Công nợ', desc: 'Thu học phí, phiếu thu', module: true },
    { slug: 'hop-dong', label: 'Hợp đồng đào tạo', desc: 'Hợp đồng và phụ lục', module: true },
    { slug: 'thu-chi', label: 'Thu chi', desc: 'Sổ thu chi của trung tâm', module: true },
    { slug: 'tai-san-cong-no', label: 'Tài sản / công nợ', desc: 'Tài sản, phải thu phải trả', module: true },
  ] },
  { items: [{ slug: 'thong-bao', label: 'Thông báo', desc: 'Thông báo nội bộ' }] },
  { id: 'he-thong', label: 'Hệ thống', desc: 'Báo cáo, cài đặt, nhật ký và sao lưu.', items: [
    { hub: 'bao-cao', label: 'Báo cáo', desc: 'Thống kê · Báo cáo quản trị' },
    { hub: 'cai-dat', label: 'Cài đặt', desc: 'Thông báo · Giấy tờ theo hạng · Lịch lý thuyết' },
    { slug: 'nhat-ky', label: 'Nhật ký hệ thống', desc: 'Lịch sử thao tác', module: true },
    { slug: 'cong-cu', label: 'Xuất dữ liệu / Sao lưu', desc: 'Xuất Excel, sao lưu dữ liệu', module: true },
    { slug: 'chi-nhanh', label: 'Chi nhánh', desc: 'Danh sách chi nhánh, trạng thái', superOnly: true },
  ] },
  { items: [{ slug: 'tro-giup', label: 'Trợ giúp' }] },
];

/** hidden: thuộc nhóm tab (để có thanh tab và quyền) nhưng không hiện thành nút trang con; chuyển qua lại ngay trong trang. adminOnly: Sắp lịch không thấy. */
export interface TabPage { slug: string; label: string; module?: boolean; office?: boolean; hidden?: boolean; adminOnly?: boolean; perm?: string; args?: Record<string, string | number> }
export interface Tab { label: string; pages: TabPage[] }

export const TAB_GROUPS: Record<string, Tab[]> = {
  'hoc-vien': [
    { label: 'Học viên', pages: [{ slug: 'hoc-vien', label: 'Danh sách' }, { slug: 'nhap-hoc-vien', label: 'Nhập nhiều học viên', office: true, adminOnly: true }, { slug: 'ghi-danh', label: 'Ghi danh / chuyển lớp', module: true }] },
    { label: 'Chờ xếp', pages: [{ slug: 'chay-tu-dong', label: 'Chạy tự động toàn bộ', office: true }, { slug: 'duyet-ly-thuyet', label: 'Duyệt lý thuyết', office: true }, { slug: 'hoc-som', label: 'Cho học sớm', office: true }, { slug: 'xep-san-tho', label: 'Chờ xếp sân thô', office: true }, { slug: 'xep-thuc-hanh', label: 'Chờ xếp thực hành', office: true }, { slug: 'xep-ruoc', label: 'Chờ xếp rước', office: true }, { slug: 'bao-zalo', label: 'Cần báo Zalo', office: true }] },
    { label: 'Tiến độ và lớp', pages: [{ slug: 'tien-do', label: 'Tiến độ học' }, { slug: 'lop-hoc', label: 'Lớp học', adminOnly: true }] },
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
  xe: [
    { label: 'Xe tập lái', pages: [{ slug: 'xe-tap-lai', label: 'Danh sách xe', module: true }, { slug: 'chi-phi-xe', label: 'Chi phí xe', module: true }, { slug: 'bao-duong-xe', label: 'Bảo dưỡng', module: true }] },
  ],
  'thue-xe': [
    { label: 'Thuê xe', pages: [{ slug: 'thue-xe', label: 'Dịch vụ thuê xe', module: true }, { slug: 'don-thue-xe', label: 'Đơn thuê xe', module: true }] },
  ],
  'cai-dat': [
    { label: 'Cài đặt', pages: [{ slug: 'cai-dat', label: 'Thông báo', module: true }, { slug: 'cai-dat-giay-to', label: 'Giấy tờ theo hạng', module: true, perm: 'cai-dat' }, { slug: 'cai-dat-ly-thuyet', label: 'Lịch lý thuyết', module: true, perm: 'cai-dat' }] },
  ],
  'bao-cao': [
    { label: 'Báo cáo', pages: [{ slug: 'bao-cao', label: 'Thống kê', module: true }, { slug: 'bao-cao-quan-tri', label: 'Báo cáo quản trị', module: true, hidden: true }] },
  ],
};

/** biz_links(): nút phụ dưới tiêu đề trang (business-core.php). */
export const PAGE_LINKS: Record<string, Record<string, string>> = {
  'hoc-vien': { 'ghi-danh': 'Lần ghi danh / chuyển lớp' }, 'hoc-phi': { 'dieu-chinh-dao-tao': 'Điều chỉnh / hoàn tiền' }, 'hop-dong': { 'dieu-chinh-dao-tao': 'Phụ lục hợp đồng' },
  'lich-hoc': { 'lich-nghiep-vu': 'Duyệt lịch / học bù' }, 'nhan-vien': { 'giao-vien-nghiep-vu': 'Lịch rảnh / đối soát giờ dạy' }, 'thue-xe': { 'don-thue-xe': 'Đơn thuê / bàn giao' },
  'bao-cao': { 'bao-cao-quan-tri': 'Báo cáo quản trị' }, 'bao-cao-quan-tri': { 'bao-cao': 'Thống kê' }, 'xe-tap-lai': { 'tai-san-cong-no': 'Tài sản / công nợ' }, 'thu-chi': { 'tai-san-cong-no': 'Phải thu / phải trả' },
};

/** router.php: các trang hợp lệ và giới hạn theo vai trò. */
export const ALLOWED_PAGES = ['quen-mat-khau', 'dang-nhap', 'dashboard', 'hoc-vien', 'lop-hoc', 'ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'dang-ky-lich', 'lich-tong', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'tep-ho-so', 'chon-ghi-danh',
  'lich-hoc', 'nhan-vien', 'xe-tap-lai', 'tien-do', 'hoc-phi', 'sat-hach', 'bao-cao', 'nhat-ky', 'hop-dong', 'ho-so-so', 'thong-bao', 'yeu-cau', 'thu-chi', 'chi-phi-xe', 'diem-danh-qr', 'cong-cu',
  'noi-dung-website', 'cai-dat', 'cai-dat-giay-to', 'cai-dat-ly-thuyet', 'ly-thuyet', 'duyet-ly-thuyet', 'xac-nhan-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'chay-tu-dong', 'san-tho', 'dat-lai-du-lieu', 'gio-day', 'xin-nghi', 'thue-xe', 'nhan-xet', 'bao-duong-xe', 'lich-ca-nhan', 'thanh-toan', 'chi-nhanh', 'tro-giup', 'bao-zalo', 'viec-hom-nay', 'nhap-hoc-vien', 'dang-ky-hoc'];
export const SCHEDULER_PAGES = ['tro-giup', 'viec-hom-nay', 'nhap-hoc-vien', 'dashboard', 'dang-nhap', 'thong-bao', 'lich-ca-nhan', 'lich-hoc', 'hoc-vien', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'chay-tu-dong', 'lop-hoc', 'tien-do', 'gio-day', 'dang-ky-lich', 'xin-nghi', 'lich-tong', 'chi-nhanh', 'bao-zalo'];
export const STUDENT_PAGES = ['tro-giup', 'dashboard', 'dang-nhap', 'yeu-cau', 'thong-bao', 'diem-danh-qr', 'hop-dong', 'lich-ca-nhan', 'thanh-toan', 'tep-ho-so', 'chon-ghi-danh', 'ly-thuyet', 'san-tho'];
/** Các trang cần quyền module (nhân viên không phải Sắp lịch). */
export const MODULE_PAGES = ['ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'nhan-vien', 'xe-tap-lai', 'thue-xe', 'thu-chi', 'chi-phi-xe', 'hoc-phi', 'hop-dong', 'ho-so-so', 'sat-hach', 'bao-cao', 'nhat-ky', 'cong-cu', 'noi-dung-website', 'cai-dat', 'nhan-xet', 'bao-duong-xe'];
