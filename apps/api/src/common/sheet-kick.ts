/** Báo "có thay đổi lịch sân thô, hãy đồng bộ sang Google Sheet sớm" mà không phải nối module với nhau (không làm gì nếu chưa bật đồng bộ). */
let handler: (() => void) | null = null;
export const onSheetKick = (fn: (() => void) | null) => { handler = fn; };
let profile: (() => void) | null = null;   // sheet Danh sách hồ sơ (tự ghi, nếu bật)
export const onProfileKick = (fn: (() => void) | null) => { profile = fn; };
/** Chỉ sheet Danh sách hồ sơ (vd điểm danh: ghi phiên DAT). */
export const kickProfileSheet = () => { try { profile?.(); } catch { /* không ảnh hưởng nghiệp vụ */ } };
export const kickSheetSync = () => { try { profile?.(); } catch { /* không ảnh hưởng nghiệp vụ */ } try { handler?.(); } catch { /* không để lỗi đồng bộ ảnh hưởng nghiệp vụ */ } };
