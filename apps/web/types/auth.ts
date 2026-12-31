/** Người dùng đăng nhập do API trả về (GET /api/auth/me). */
export interface Me {
  id: number; name: string; username: string; role: 'admin' | 'giao_vien' | 'sap_lich' | 'hoc_vien';
  superAdmin: boolean; isStudent: boolean; access: string[]; csrf: string; schedulerPages?: string[];
}
export interface AuthStatus { hasStaff: boolean }
/** Trạng thái trả về của một hành động biểu mẫu (server action). */
export interface FormState { error?: string; ok?: string; /** Lỗi từng ô: tên ô → câu báo. */ loi?: Record<string, string> }
