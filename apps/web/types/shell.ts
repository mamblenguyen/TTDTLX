/** Số đơn cần xử lý theo trang (GET /api/dashboard/pending): `total` là tổng, còn lại tính theo từng trang. */
export interface Pending { total: number; [slug: string]: number }
/** Bộ lọc chi nhánh trên thanh trên (GET /api/branches/filter). */
export interface BranchFilterData { show: boolean; branches: { id: number; name: string }[]; selected: number[] }
