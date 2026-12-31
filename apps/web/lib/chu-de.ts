/**
 * Đổi chữ kỹ thuật trong câu do hệ thống trả về sang chữ nhân viên hiểu, CHỈ khi hiện lên màn hình.
 * Dữ liệu và luồng gửi tin không đổi.
 */
const DOI: [RegExp, string][] = [
  [/chưa quan tâm (?:Zalo )?OA/gi, 'chưa bấm Quan tâm Zalo trung tâm'], [/không quan tâm (?:Zalo )?OA/gi, 'không quan tâm Zalo trung tâm'], [/bỏ quan tâm (?:Zalo )?OA/gi, 'đã bỏ quan tâm Zalo trung tâm'],
  [/webhook n8n/gi, 'địa chỉ gửi tin tự động'], [/webhook/gi, 'địa chỉ gửi tin'],
  [/tin ZBS tốn phí/gi, 'tin trả phí'], [/tin ZBS/gi, 'tin trả phí'], [/\bZBS\b/g, 'tin trả phí'],
  [/\bZalo OA\b/g, 'Zalo trung tâm'], [/\bOA\b/g, 'Zalo trung tâm'], [/\bn8n\b/gi, 'hệ thống tự gửi'],
  [/hệ thống tự gửi (sẽ )?tự gửi/gi, 'hệ thống $1tự gửi'], [/hệ thống tự gửi (sẽ|không|chưa|đã|đang|báo|gửi|nhận)/gi, 'hệ thống $1'],
];
export function deHieu(s: string | null | undefined): string {
  let out = String(s ?? '');
  for (const [r, t] of DOI) out = out.replace(r, t);
  return out.replace(/^hệ/, 'Hệ');
}
