/** Báo "học viên vừa đăng ký xong qua link" cho các bên quan tâm (vd gọi webhook n8n) mà không nối cứng module. Lỗi bên nhận không ảnh hưởng đăng ký. */
export interface RegistrationEvent { token: string; studentId: number; /** Hạng mục đăng ký: san_tho (mặc định) | sa_hinh | duong_truong */ cat?: string; results: { key: string; ok: boolean; official?: boolean; teacher?: string; vehicle?: string }[] }
let handler: ((e: RegistrationEvent) => void) | null = null;
export const onRegistration = (fn: ((e: RegistrationEvent) => void) | null) => { handler = fn; };
export const emitRegistration = (e: RegistrationEvent) => { try { handler?.(e); } catch { /* không để lỗi bên nhận ảnh hưởng đăng ký */ } };

/** Hồ sơ học viên vừa được tạo mới (chỉ khi tạo, không phải khi sửa). */
let hsmHandler: ((studentId: number) => void) | null = null;
export const onHoSoMoi = (fn: ((studentId: number) => void) | null) => { hsmHandler = fn; };
export const emitHoSoMoi = (studentId: number) => { try { hsmHandler?.(studentId); } catch { /* không để lỗi bên nhận ảnh hưởng việc tạo hồ sơ */ } };

/** Nhân viên vừa bấm "Gửi tin khai giảng" của một lớp (mã lớp). */
let kgHandler: ((classId: number) => void) | null = null;
export const onKhaiGiang = (fn: ((classId: number) => void) | null) => { kgHandler = fn; };
export const emitKhaiGiang = (classId: number) => { try { kgHandler?.(classId); } catch { /* không để lỗi bên nhận ảnh hưởng thao tác */ } };
