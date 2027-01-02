/**
 * Nhãn xe cho màn hình của NHÂN VIÊN và THẦY: "65C-186.65 · Xe tải Jac" (biển số + tên thường gọi trên lịch).
 * Không dùng cho tin nhắn, dữ liệu gửi n8n và trang của học viên: các chỗ đó vẫn chỉ ghi biển số.
 */
export function xeLabel(v?: { plateNumber: string; name?: string | null } | null): string {
  if (!v) return '';
  const ten = (v.name ?? '').trim();
  return ten && ten.toUpperCase() !== v.plateNumber.toUpperCase() ? `${v.plateNumber} · ${ten}` : v.plateNumber;
}
