/**
 * Trường "chuyên môn" thường là danh sách mã hạng ("B, C1") hoặc "Tất cả hạng", nhưng có hồ sơ ghi chữ tự do
 * ("Giáo viên lý thuyết. Dạy tại Cần Thơ"). Ô tick hạng không biểu diễn được chữ tự do, nên phải giữ nguyên,
 * nếu không lưu hồ sơ sẽ xoá mất. Trả về chữ cần giữ, hoặc '' khi ô tick biểu diễn đủ nội dung.
 */
export function freeHangText(value: unknown, licenses: string[]): string {
  const text = String(value ?? '').trim();
  if (/^(tất|toàn|all)( cả| bộ)?( hạng)?\.?$/i.test(text.normalize('NFC'))) return '';
  return text.toUpperCase().split(/[,;\s]+/).filter(Boolean).every((c) => licenses.includes(c)) ? '' : text;
}
