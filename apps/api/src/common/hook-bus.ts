/** Báo "học viên vừa đăng ký xong qua link" cho các bên quan tâm (vd gọi webhook n8n) mà không nối cứng module. Lỗi bên nhận không ảnh hưởng đăng ký. */
export interface RegistrationEvent { token: string; studentId: number; /** Hạng mục đăng ký: san_tho (mặc định) | sa_hinh | duong_truong */ cat?: string; results: { key: string; ok: boolean; official?: boolean; teacher?: string; vehicle?: string }[] }
let handler: ((e: RegistrationEvent) => void) | null = null;
export const onRegistration = (fn: ((e: RegistrationEvent) => void) | null) => { handler = fn; };
export const emitRegistration = (e: RegistrationEvent) => { try { handler?.(e); } catch { /* không để lỗi bên nhận ảnh hưởng đăng ký */ } };
