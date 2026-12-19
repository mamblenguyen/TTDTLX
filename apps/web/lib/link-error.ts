/** Câu báo lỗi cho trang link công khai: chỉ dùng lời nhắn của máy chủ khi đó là câu tiếng Việt do hệ thống viết; lỗi kỹ thuật thô (vd 'Cannot GET /api/...', khi link thiếu mã) được thay bằng câu thân thiện. */
export const LINK_INVALID = 'Liên kết không hợp lệ hoặc đã hết hạn.';

export function linkError(data: unknown): string {
  const m = (data as { message?: unknown } | null | undefined)?.message;
  const text = Array.isArray(m) ? String(m[0] ?? '') : typeof m === 'string' ? m : '';
  if (!text.trim() || /^Cannot (GET|POST|PUT|PATCH|DELETE)\b/i.test(text) || /\/api\//.test(text)) return LINK_INVALID;
  return text;
}
