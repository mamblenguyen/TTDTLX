// Giữ khớp apps/api/src/common/constants.ts và common/documents.ts
export const LICENSES = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
export const STUDENT_STATUS = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX', 'Nghỉ', 'Lưu trữ'];
export const DOC_TYPES: Record<string, string> = { cccd: 'CCCD/CMND', anh: 'Ảnh thẻ', gksk: 'Giấy khám sức khỏe', don_dang_ky: 'Đơn đề nghị học lái xe', gplx_cu: 'Giấy phép lái xe hiện có', thcs: 'Xác nhận/bằng tốt nghiệp THCS trở lên', khai_tg_lai_an_toan: 'Bản khai thời gian lái xe an toàn', khac: 'Giấy tờ khác' };
export const DOC_STATUS_LABEL: Record<string, [string, 'green' | 'red' | 'gray' | 'blue']> = {
  ok: ['Đủ', 'green'], missing: ['Thiếu', 'red'], expired: ['Hết hạn', 'red'], expiring: ['Sắp hết hạn', 'blue'], stale: ['Quá hạn giá trị', 'red'], pending: ['Chờ duyệt', 'blue'], rejected: ['Bị từ chối', 'red'],
  valid: ['Hợp lệ', 'green'], superseded: ['Đã thay bằng bản mới', 'gray'],
};
