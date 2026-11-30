/** Menu và nhóm tab – danh sách trang theo vai trò. */

/** Trang tạm ẩn khỏi giao diện: menu, tab, nút, liên kết và truy cập trực tiếp. Dữ liệu và API giữ nguyên.
 *  Muốn hiện lại một trang: xóa tên trang khỏi danh sách này. (Nhóm chưa dùng: thuê xe, thu chi, tài sản/công nợ, hợp đồng và phụ lục, hồ sơ số, nhận xét học viên.) */
export const HIDDEN_PAGES = ['thu-chi', 'tai-san-cong-no', 'thue-xe', 'don-thue-xe', 'hop-dong', 'dieu-chinh-dao-tao', 'ho-so-so', 'nhan-xet'];
export const isHiddenPage = (slug: string) => HIDDEN_PAGES.includes(slug);

export interface NavItem { slug?: string; hub?: string; label: string; desc?: string; module?: boolean; superOnly?: boolean; /** Chỉ quản trị viên / Sắp lịch */ office?: boolean }
export interface NavGroup { id?: string; label?: string; desc?: string; items: NavItem[] }

export const STUDENT_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] },
  { items: [{ slug: 'lich-ca-nhan', label: 'Lịch học của tôi' }] }, { items: [{ slug: 'ly-thuyet', label: 'Lịch lý thuyết' }] },
  { items: [{ slug: 'yeu-cau', label: 'Đơn trực tuyến' }] },
  { items: [{ slug: 'thong-bao', label: 'Thông báo' }] },
  { items: [{ slug: 'hop-dong', label: 'Hợp đồng của tôi' }] },
  { items: [{ slug: 'thanh-toan', label: 'Đóng học phí' }] },
  { items: [{ slug: 'tro-giup', label: 'Cài đặt & Trợ giúp' }] },
];

export const STAFF_NAV: NavGroup[] = [
  { items: [{ slug: 'dashboard', label: 'Tổng quan' }] },
  { items: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', office: true }] },
  { id: 'dao-tao', label: 'Đào tạo', desc: 'Học viên, lớp học, giáo viên, tiến độ và kết quả sát hạch.', items: [
    { hub: 'hoc-vien', label: 'Học viên', desc: 'Hồ sơ học viên · Ghi danh / chuyển lớp' },
    { slug: 'lop-hoc', label: 'Lớp học', desc: 'Khóa, lớp và sĩ số' },
    { slug: 'dieu-chinh-dao-tao', label: 'Phụ lục / điều chỉnh', desc: 'Điều chỉnh đào tạo, hoàn tiền', module: true },
    { slug: 'tien-do', label: 'Tiến độ học', desc: 'Theo dõi giờ học, km DAT' },
    { slug: 'sat-hach', label: 'Sát hạch', desc: 'Kỳ thi và kết quả', module: true },
    { slug: 'nhan-xet', label: 'Nhận xét học viên', desc: 'Đánh giá sau buổi học', module: true },
    { slug: 'noi-dung-website', label: 'Khóa học', desc: 'Giá, hạng, nội dung học và giấy tờ của khóa học', module: true },
    { slug: 'nhan-vien', label: 'Nhân viên / Giáo viên', desc: 'Tài khoản và phân quyền', module: true },
    { slug: 'ho-so-so', label: 'Kho hồ sơ số', desc: 'Tệp hồ sơ đã số hóa', module: true },
  ] },
  { id: 'lich', label: 'Lịch học', desc: 'Lịch tuần, điểm danh, duyệt đơn và lịch rảnh giáo viên.', items: [
    { hub: 'lich', label: 'Lịch học', desc: 'Lịch tuần · Điểm danh · Duyệt đơn' },
    { slug: 'giao-vien-nghiep-vu', label: 'Lịch rảnh / giờ dạy', desc: 'Lịch rảnh, đối soát giờ dạy', module: true },
  ] },
  { id: 'tai-chinh', label: 'Tài chính', desc: 'Học phí và công nợ của học viên.', items: [
    { slug: 'hoc-phi', label: 'Học phí / Công nợ', desc: 'Thu học phí, phiếu thu', module: true },
    { slug: 'hop-dong', label: 'Hợp đồng đào tạo', desc: 'Hợp đồng và phụ lục', module: true },
    { slug: 'thu-chi', label: 'Thu chi', desc: 'Sổ thu chi của trung tâm', module: true },
    { slug: 'tai-san-cong-no', label: 'Tài sản / công nợ', desc: 'Tài sản, phải thu phải trả', module: true },
  ] },
  { id: 'xe', label: 'Xe tập lái', desc: 'Danh sách xe, chi phí vận hành và bảo dưỡng.', items: [
    { hub: 'xe', label: 'Xe tập lái', desc: 'Danh sách xe · Chi phí xe · Bảo dưỡng' },
    { hub: 'thue-xe', label: 'Thuê xe', desc: 'Dịch vụ thuê xe · Đơn thuê xe' },
  ] },
  { id: 'he-thong', label: 'Hệ thống', desc: 'Thông báo, báo cáo, nhật ký và cài đặt.', items: [
    { slug: 'thong-bao', label: 'Thông báo', desc: 'Thông báo nội bộ' },
    { hub: 'bao-cao', label: 'Báo cáo', desc: 'Thống kê · Báo cáo quản trị' },
    { slug: 'nhat-ky', label: 'Nhật ký hệ thống', desc: 'Lịch sử thao tác', module: true },
    { slug: 'cong-cu', label: 'Xuất dữ liệu / Sao lưu', desc: 'Xuất Excel, sao lưu dữ liệu', module: true },
    { hub: 'cai-dat', label: 'Cài đặt', desc: 'Thông báo · Giấy tờ theo hạng' },
    { slug: 'chi-nhanh', label: 'Chi nhánh', desc: 'Danh sách chi nhánh, trạng thái', superOnly: true },
  ] },
  { items: [{ slug: 'tro-giup', label: 'Trợ giúp' }] },
];

export interface TabPage { slug: string; label: string; module?: boolean; office?: boolean; perm?: string; args?: Record<string, string | number> }
export interface Tab { label: string; pages: TabPage[] }

export const TAB_GROUPS: Record<string, Tab[]> = {
  'hoc-vien': [
    { label: 'Danh sách học viên', pages: [{ slug: 'hoc-vien', label: 'Danh sách học viên' }] },
    { label: 'Ghi danh / chuyển lớp', pages: [{ slug: 'ghi-danh', label: 'Ghi danh / chuyển lớp', module: true }] },
    { label: 'Duyệt lịch lý thuyết', pages: [{ slug: 'duyet-ly-thuyet', label: 'Duyệt lịch lý thuyết', office: true }] },
    { label: 'Chờ xếp thực hành', pages: [{ slug: 'xep-thuc-hanh', label: 'Chờ xếp thực hành', office: true }] },
    { label: 'Chờ xếp rước', pages: [{ slug: 'xep-ruoc', label: 'Chờ xếp rước', office: true }] },
    { label: 'Nhập nhiều học viên', pages: [{ slug: 'nhap-hoc-vien', label: 'Nhập nhiều học viên', office: true }] },
  ],
  lich: [
    { label: 'Lịch tổng', pages: [{ slug: 'lich-tong', label: 'Lịch tổng', office: true }] },
    { label: 'Lịch tuần', pages: [{ slug: 'lich-ca-nhan', label: 'Lịch tuần' }] },
    { label: 'Điểm danh', pages: [{ slug: 'lich-hoc', label: 'Điểm danh', args: { bang: 1 } }] },
    { label: 'Giờ dạy giáo viên', pages: [{ slug: 'gio-day', label: 'Giờ dạy giáo viên' }] },
    { label: 'Xin nghỉ dạy', pages: [{ slug: 'xin-nghi', label: 'Xin nghỉ dạy' }] },
    { label: 'Báo khách qua Zalo', pages: [{ slug: 'bao-zalo', label: 'Báo khách qua Zalo', office: true }] },
    { label: 'Duyệt đơn', pages: [
      { slug: 'lich-nghiep-vu', label: 'Học bù / đổi lịch / bảo lưu', module: true },
      { slug: 'dang-ky-lich', label: 'Đăng ký lịch học', module: true, perm: 'lich-nghiep-vu' },
      { slug: 'yeu-cau', label: 'Đơn trực tuyến & xác nhận thanh toán' },
    ] },
  ],
  xe: [
    { label: 'Danh sách xe', pages: [{ slug: 'xe-tap-lai', label: 'Danh sách xe', module: true }] },
    { label: 'Chi phí xe', pages: [{ slug: 'chi-phi-xe', label: 'Chi phí xe', module: true }] },
    { label: 'Bảo dưỡng', pages: [{ slug: 'bao-duong-xe', label: 'Bảo dưỡng', module: true }] },
  ],
  'thue-xe': [
    { label: 'Dịch vụ thuê xe', pages: [{ slug: 'thue-xe', label: 'Dịch vụ thuê xe', module: true }] },
    { label: 'Đơn thuê xe', pages: [{ slug: 'don-thue-xe', label: 'Đơn thuê xe', module: true }] },
  ],
  'cai-dat': [
    { label: 'Thông báo', pages: [{ slug: 'cai-dat', label: 'Thông báo', module: true }] },
    { label: 'Giấy tờ theo hạng', pages: [{ slug: 'cai-dat-giay-to', label: 'Giấy tờ theo hạng', module: true, perm: 'cai-dat' }] },
    { label: 'Lịch lý thuyết', pages: [{ slug: 'cai-dat-ly-thuyet', label: 'Lịch lý thuyết', module: true, perm: 'cai-dat' }] },
  ],
  'bao-cao': [
    { label: 'Thống kê', pages: [{ slug: 'bao-cao', label: 'Thống kê', module: true }] },
    { label: 'Báo cáo quản trị', pages: [{ slug: 'bao-cao-quan-tri', label: 'Báo cáo quản trị', module: true }] },
  ],
};

/** biz_links(): nút phụ dưới tiêu đề trang (business-core.php). */
export const PAGE_LINKS: Record<string, Record<string, string>> = {
  'hoc-vien': { 'ghi-danh': 'Lần ghi danh / chuyển lớp' }, 'hoc-phi': { 'dieu-chinh-dao-tao': 'Điều chỉnh / hoàn tiền' }, 'hop-dong': { 'dieu-chinh-dao-tao': 'Phụ lục hợp đồng' },
  'lich-hoc': { 'lich-nghiep-vu': 'Duyệt lịch / học bù' }, 'nhan-vien': { 'giao-vien-nghiep-vu': 'Lịch rảnh / đối soát giờ dạy' }, 'thue-xe': { 'don-thue-xe': 'Đơn thuê / bàn giao' },
  'bao-cao': { 'bao-cao-quan-tri': 'Báo cáo quản trị' }, 'xe-tap-lai': { 'tai-san-cong-no': 'Tài sản / công nợ' }, 'thu-chi': { 'tai-san-cong-no': 'Phải thu / phải trả' },
};

/** router.php: các trang hợp lệ và giới hạn theo vai trò. */
export const ALLOWED_PAGES = ['quen-mat-khau', 'dang-nhap', 'dashboard', 'hoc-vien', 'lop-hoc', 'ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'dang-ky-lich', 'lich-tong', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'tep-ho-so', 'chon-ghi-danh',
  'lich-hoc', 'nhan-vien', 'xe-tap-lai', 'tien-do', 'hoc-phi', 'sat-hach', 'bao-cao', 'nhat-ky', 'hop-dong', 'ho-so-so', 'thong-bao', 'yeu-cau', 'thu-chi', 'chi-phi-xe', 'diem-danh-qr', 'cong-cu',
  'noi-dung-website', 'cai-dat', 'cai-dat-giay-to', 'cai-dat-ly-thuyet', 'ly-thuyet', 'duyet-ly-thuyet', 'xac-nhan-ly-thuyet', 'xep-thuc-hanh', 'xep-ruoc', 'san-tho', 'dat-lai-du-lieu', 'gio-day', 'xin-nghi', 'thue-xe', 'nhan-xet', 'bao-duong-xe', 'lich-ca-nhan', 'thanh-toan', 'chi-nhanh', 'tro-giup', 'bao-zalo', 'viec-hom-nay', 'nhap-hoc-vien', 'dang-ky-hoc'];
export const SCHEDULER_PAGES = ['tro-giup', 'viec-hom-nay', 'nhap-hoc-vien', 'dashboard', 'dang-nhap', 'thong-bao', 'lich-ca-nhan', 'lich-hoc', 'hoc-vien', 'duyet-ly-thuyet', 'xep-thuc-hanh', 'xep-ruoc', 'lop-hoc', 'tien-do', 'gio-day', 'dang-ky-lich', 'xin-nghi', 'lich-tong', 'chi-nhanh', 'bao-zalo'];
export const STUDENT_PAGES = ['tro-giup', 'dashboard', 'dang-nhap', 'yeu-cau', 'thong-bao', 'diem-danh-qr', 'hop-dong', 'lich-ca-nhan', 'thanh-toan', 'tep-ho-so', 'chon-ghi-danh', 'ly-thuyet', 'san-tho'];
/** Các trang cần quyền module (nhân viên không phải Sắp lịch). */
export const MODULE_PAGES = ['ghi-danh', 'dieu-chinh-dao-tao', 'lich-nghiep-vu', 'giao-vien-nghiep-vu', 'don-thue-xe', 'tai-san-cong-no', 'bao-cao-quan-tri', 'nhan-vien', 'xe-tap-lai', 'thue-xe', 'thu-chi', 'chi-phi-xe', 'hoc-phi', 'hop-dong', 'ho-so-so', 'sat-hach', 'bao-cao', 'nhat-ky', 'cong-cu', 'noi-dung-website', 'cai-dat', 'nhan-xet', 'bao-duong-xe'];
