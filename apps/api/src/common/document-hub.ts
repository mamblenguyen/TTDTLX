/** Quy tắc thuần của Kho hồ sơ số (business-files.php). */
export const HUB_OWNER_TYPES = ['student', 'teacher', 'vehicle'];
export const HUB_DOCUMENT_TYPES = ['CCCD', 'Giấy khám sức khỏe', 'GPLX', 'Đơn đề nghị học lái xe', 'Ảnh 3×4', 'Bản khai thời gian lái xe an toàn', 'Bằng tốt nghiệp THCS', 'Giấy tờ cư trú (người nước ngoài)', 'Hộ chiếu', 'Xác nhận hoàn thành khóa đào tạo', 'Giấy phép dạy lái', 'Bằng tốt nghiệp chuyên môn', 'Chứng chỉ nghiệp vụ sư phạm', 'Giấy chứng nhận tập huấn', 'Đăng ký xe', 'Kiểm định', 'Bảo hiểm', 'Giấy phép xe tập lái', 'Khác'];

/** Điều kiện chặn khi duyệt (biz_document_review), theo đúng thứ tự và câu chữ của bản gốc. */
export function reviewBlockers(d: { expiry: string; type: string; no: string; hasNewerValid: boolean }, today: string): string | null {
  if (d.expiry && d.expiry < today) return 'Tài liệu đã hết hạn.';
  if (d.type === 'Giấy khám sức khỏe' && (!d.no || !d.expiry)) return 'Giấy khám sức khỏe cần số giấy và hạn sử dụng trước khi duyệt.';
  if (d.hasNewerValid) return 'Đã có phiên bản mới hơn được duyệt. Không duyệt lùi phiên bản cũ.';
  return null;
}
