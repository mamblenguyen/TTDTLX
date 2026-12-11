/** Báo "có thay đổi lịch sân thô, hãy đồng bộ sang Google Sheet sớm" mà không phải nối module với nhau (không làm gì nếu chưa bật đồng bộ). */
let handler: (() => void) | null = null;
export const onSheetKick = (fn: (() => void) | null) => { handler = fn; };
export const kickSheetSync = () => { try { handler?.(); } catch { /* không để lỗi đồng bộ ảnh hưởng nghiệp vụ */ } };
