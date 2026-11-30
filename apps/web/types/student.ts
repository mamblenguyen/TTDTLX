/** Một dòng trong danh sách học viên (GET /api/students). */
export interface StudentItem {
  id: number; profileCode: string | null; fullName: string; licenseClass: string | null; phone: string | null;
  branch?: string; note?: string; class: { name: string } | null; status: string; owner: { name: string } | null;
  tuitionTotal?: number; paid?: number;
}
export interface StudentList { total: number; items: StudentItem[] }
