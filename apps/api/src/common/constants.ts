export const ROLES = { ADMIN: 'admin', TEACHER: 'giao_vien', SCHEDULER: 'sap_lich', STUDENT: 'hoc_vien' } as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];
export const LICENSE_CLASSES = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
export const SESSION_TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'] as const;
export const PRACTICE_CATEGORIES = ['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu'] as const;
/** Hạng mục buổi học => [nhãn, loại buổi]. */
export const SESSION_CATEGORIES: Record<string, [string, string]> = {
  ly_thuyet: ['Lý thuyết tại lớp', 'Lý thuyết'],
  san_tho: ['Thực hành sân thô', 'Thực hành'],   // tự chọn: làm quen xe trên sân, buổi nhóm 2–3 học viên
  sa_hinh: ['Thực hành sa hình', 'Thực hành'],
  duong_truong: ['Thực hành đường trường (DAT)', 'Thực hành'],
  thi_thu: ['Thực hành thi thử', 'Thực hành'],
  cam_ung: ['Cảm ứng sa hình (mô phỏng)', 'Mô phỏng'],
  cam_ung_duong_truong: ['Cảm ứng đường trường (mô phỏng)', 'Mô phỏng'],
  thi: ['Ngày thi', 'Thi'],
};
export const STUDENT_STATUSES = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX', 'Nghỉ', 'Lưu trữ'];
export const ACTIVE_FOR_TRAINING = ['Đang học', 'Chờ thi'];
export const INACTIVE_STATUSES = ['Bảo lưu', 'Nghỉ', 'Lưu trữ'];
/** Trang/module mà người Sắp lịch được vào (mặc định chặn, chỉ mở những mục cần dùng). */
export const SCHEDULER_PAGES = ['dashboard', 'thong-bao', 'lich-ca-nhan', 'lich-hoc', 'hoc-vien', 'lop-hoc', 'tien-do', 'gio-day', 'dang-ky-lich', 'xin-nghi', 'lich-tong', 'bao-zalo', 'viec-hom-nay', 'nhap-hoc-vien', 'tinh-noi-o', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'chay-tu-dong', 'tin-zalo'];
/** Mục Sắp lịch KHÔNG có sẵn nhưng quản trị viên cấp cao có thể cấp thêm (người xếp xe: xe, chi phí xe, bảo dưỡng, thuê xe; người được chỉnh điều kiện gửi tin Zalo). */
export const SCHEDULER_EXTRA_MODULES = ['xe-tap-lai', 'chi-phi-xe', 'bao-duong-xe', 'thue-xe', 'don-thue-xe', 'chinh-dieu-kien-tin'];
export const MODULES: Record<string, string> = {
  'ghi-danh': 'Ghi danh / hồ sơ cá nhân', 'dieu-chinh-dao-tao': 'Phụ lục / điều chỉnh đào tạo', 'lich-nghiep-vu': 'Duyệt lịch / học bù',
  'giao-vien-nghiep-vu': 'Lịch rảnh / giờ dạy', 'don-thue-xe': 'Đơn thuê xe', 'tai-san-cong-no': 'Tài sản / phải thu phải trả', 'bao-cao-quan-tri': 'Báo cáo quản trị',
  'nhan-vien': 'Nhân viên / Giáo viên', 'xe-tap-lai': 'Xe tập lái', 'thue-xe': 'Dịch vụ thuê xe', 'thu-chi': 'Thu chi', 'chi-phi-xe': 'Nhiên liệu / Bảo dưỡng',
  'hoc-phi': 'Học phí / Công nợ', 'hop-dong': 'Hợp đồng đào tạo', 'ho-so-so': 'Kho hồ sơ số', 'sat-hach': 'Sát hạch', 'bao-cao': 'Báo cáo', 'nhat-ky': 'Nhật ký hệ thống',
  'cong-cu': 'Xuất dữ liệu / Sao lưu', 'noi-dung-website': 'Khóa học (nội dung website)', 'cai-dat': 'Cài đặt thông báo', 'nhan-xet': 'Nhận xét học viên', 'bao-duong-xe': 'Bảo dưỡng xe', 'chinh-dieu-kien-tin': 'Chỉnh điều kiện gửi tin Zalo',
};
export const SESSION_LOCK = 'dtlx-calendar-write';
