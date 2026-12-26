/** Đề xuất thực hành tự động (sân thô / sa hình / DAT) chờ duyệt: nhận biết đề xuất quá hạn. Hàm thuần. */
export const NEED_REPLAN_WARNING = 'Cần chọn lại: các buổi đề xuất đã qua ngày và hệ thống chưa tìm được giờ mới. Bấm "Chỉnh đề xuất" để chọn thầy hoặc ngày khác.';
/** Đề xuất có buổi từ hôm nay trở về trước (đề xuất chỉ xếp từ ngày mai) hoặc không còn buổi nào → cần tính lại. */
export const isStaleProposal = (items: { date?: unknown }[] | null | undefined, today: string): boolean =>
  !Array.isArray(items) || !items.length || items.some((it) => String(it?.date ?? '') <= today);
/** Bỏ cảnh báo "Cần chọn lại" cũ (khi đã dời được hoặc người sắp lịch đã chỉnh). */
export const withoutReplanWarning = (w: string[] | null | undefined): string[] => (Array.isArray(w) ? w : []).filter((x) => x !== NEED_REPLAN_WARNING);
