/** Danh sách và biểu mẫu lớp học (GET /api/class-form, /api/class-form/:id). */
export interface ClassRow { id: number; name: string; license: string; teachers: string; students: number; capacity: number; start: string; status: string; /** Trường của khóa. */ truong?: string; /** Số học viên của lớp đang mở mà khóa và hồ sơ đều chưa có trường: chưa được gửi link học online. */ thieuTruong?: number; canEdit: boolean }
export interface ClassList { rows: ClassRow[]; total: number; page: number; perPage: number; isAdmin: boolean; canCreate: boolean }

export interface CurriculumRow { ten: string; loai?: string; so_luong: number; toi_da?: number; don_vi: string; gio_kem?: number; bat_buoc?: boolean; ap_dung_tu?: string[] }
export interface ClassCourse { id: number; title: string; license: string; curriculum: CurriculumRow[] | null }
export interface ClassCandidate { id: number; name: string; phone: string; license: string; course: number; branch: number; owner: number; cccd: string; inClass: boolean; locked: boolean; nhan: string[]; uuTien: boolean }
export interface ClassFormData {
  id: number | null; isAdmin: boolean; canAssign: boolean; studentsOnly: boolean;
  khoa: { truongId: number; ltOnline: string; datTu: string; thiThang: string; thiTn: string; thiSh: string; ghiChu: string; dot: number; guiLuc: string }; truongs: { id: number; name: string; coLink: boolean }[]; /** Loại tin khai giảng có đang bật không (tắt thì ẩn khung gửi tin). */ tinKhaiGiangBat: boolean;
  values: { name: string; start: string; end: string; license: string; capacity: number; location: string; status: string; courseId: number; parts: string[]; req: Record<string, number> };
  courses: ClassCourse[]; examParts: [string, string][];
  teachers: { id: number; fullName: string }[]; selected: { lt: number[]; th: number[] }; defaults: { lt: number; th: number };
  candidates: ClassCandidate[]; owners: { id: number; name: string }[]; defaultOwner: number; branchOptions: { id: number; name: string }[]; classNames: string[];
}
/** Khung "Tin khai giảng" (GET /api/class-form/:id/tin-khoa). */
export interface TinKhoaHv { id: number; ten: string; sdt: string; tt: 'da_nhan' | 'da_bao_tay' | 'can_bao_tay' | 'khong_gui' | 'loi' | 'dang_gui' | 'cho_gui' | 'chua_gui'; nhan: string; luc: string; tin: string; thieu: string[] }
export interface TinKhoa { dot: number; gui_luc: string; da_doi: boolean; loai_tin_bat: boolean; gui_ngay: boolean; kem_mat_khau: boolean; co_moc: boolean; dang_mo: boolean; tong: number; da_nhan: number; can_bao_tay: number; khong_gui: number; chua_nhan: number; dang_gui: number; hoc_vien: TinKhoaHv[] }
