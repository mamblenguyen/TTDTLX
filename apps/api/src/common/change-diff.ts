/**
 * So sánh bản ghi trước/sau khi sửa để nhật ký hệ thống ghi rõ "đổi gì, từ gì sang gì" (hàm thuần, không truy cập CSDL).
 */

export interface FieldChange { field: string; from: unknown; to: unknown }
export interface RecordChange { model: string; id: number; action: 'create' | 'update' | 'delete'; changes: FieldChange[] }

/** Bảng được theo dõi thay đổi chi tiết (các bảng nghiệp vụ chính; bảng trung gian, thông báo, nhật ký… không theo dõi). */
export const TRACKED_MODELS = new Set(['Student', 'Staff', 'Account', 'Course', 'Class', 'ClassTeacher', 'Vehicle', 'Session', 'SessionParticipant', 'Attendance', 'Payment', 'Contract', 'ExamSession', 'ExamResult',
  'FinanceEntry', 'Obligation', 'RevenueEntry', 'VehicleCost', 'VehicleMaintenance', 'RentalOrder', 'RentalVehicle', 'Request', 'Branch', 'Payroll', 'TeacherSlot', 'PickupRequest', 'StudentFeedback']);

/** Trường không ghi (nhiễu hoặc quá nặng). */
const SKIP = new Set(['updatedAt', 'createdAt', 'history', 'staff_events', 'revision', 'lastLogin', 'failedAttempts', 'lockedUntil', 'curriculumSnapshot']);
/** Trường bí mật: chỉ ghi "đã đổi", không ghi giá trị. */
const SECRET = /password|hash|secret|token|otp/i;
const MAX_VALUE = 300, MAX_CHANGES = 60;

export const SECRET_MASK = '••• (đã đổi)';

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && typeof (v as any).toFixed !== 'function';

/** Giá trị gọn để hiển thị: ngày → yyyy-mm-dd (hoặc có giờ), số thập phân → chuỗi, văn bản dài cắt bớt, JSON → chuỗi. */
export function plain(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString().replace(/T00:00:00\.000Z$/, '').replace(/\.000Z$/, 'Z');
  if (typeof v === 'object') { const x = typeof (v as any).toFixed === 'function' ? String(v) : JSON.stringify(v); return x.length > MAX_VALUE ? x.slice(0, MAX_VALUE) + '…' : x; }
  if (typeof v === 'string') return v.length > MAX_VALUE ? v.slice(0, MAX_VALUE) + '…' : v;
  return v;
}
const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));
/** Mã CCCD: chỉ giữ 4 số cuối trong nhật ký (nhật ký không phải nơi lưu số giấy tờ đầy đủ). */
const maskField = (k: string, v: unknown) => (SECRET.test(k) ? SECRET_MASK : k === 'cccd' && typeof v === 'string' && v.length > 4 ? '••••••••' + v.slice(-4) : v);

/** Bóc giá trị Prisma: {set: x} → x; thao tác quan hệ / tăng giảm → undefined (không so sánh). */
export function unwrap(v: unknown): unknown {
  if (isPlain(v) && 'set' in v && Object.keys(v).length === 1) return v.set;
  if (isPlain(v) && ['connect', 'disconnect', 'create', 'update', 'increment', 'decrement', 'multiply', 'push'].some((k) => k in v)) return undefined;
  return v;
}

/** Danh sách thay đổi giữa hai bản ghi (chỉ những trường có trong `next`). Trường JSON dạng đối tượng được so sánh sâu một cấp ("data.ghi_chu"). */
export function diffRecord(before: Record<string, unknown> | null, next: Record<string, unknown>): FieldChange[] {
  const out: FieldChange[] = [];
  for (const k of Object.keys(next)) {
    if (SKIP.has(k)) continue;
    const nv = unwrap(next[k]); if (nv === undefined) continue;
    const ov = before ? before[k] : null;
    if (isPlain(nv) && (isPlain(ov) || ov == null) && k !== 'snapshot') {
      const o = (ov ?? {}) as Record<string, unknown>;
      for (const kk of new Set([...Object.keys(nv), ...Object.keys(o)])) {
        if (SKIP.has(kk)) continue;
        const a = o[kk], b = nv[kk];
        if (!same(a, b)) out.push({ field: `${k}.${kk}`, from: maskField(kk, plain(a)), to: maskField(kk, plain(b)) });
      }
      continue;
    }
    if (!same(ov, nv)) out.push({ field: k, from: maskField(k, plain(ov)), to: maskField(k, plain(nv)) });
  }
  return out.slice(0, MAX_CHANGES);
}

/** Bản ghi mới / vừa xóa: liệt kê các trường có giá trị (một phía rỗng). */
export function snapshotChanges(row: Record<string, unknown> | null, side: 'to' | 'from'): FieldChange[] {
  if (!row) return [];
  const out: FieldChange[] = [];
  for (const k of Object.keys(row)) {
    if (SKIP.has(k) || k === 'id') continue;
    let v = row[k]; if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (isPlain(v) && !Object.keys(v).length) continue;
    v = maskField(k, plain(v));
    out.push(side === 'to' ? { field: k, from: null, to: v } : { field: k, from: v, to: null });
    if (out.length >= MAX_CHANGES) break;
  }
  return out;
}

/** Nhãn tiếng Việt của các trường hay gặp (trường lạ hiện đúng tên gốc). */
export const FIELD_LABEL: Record<string, string> = {
  fullName: 'Họ tên', phone: 'Số điện thoại', email: 'Email', address: 'Địa chỉ', dob: 'Ngày sinh', gender: 'Giới tính', cccd: 'Số CCCD', cccdIssuedAt: 'Ngày cấp CCCD', cccdIssuedPlace: 'Nơi cấp CCCD',
  licenseClass: 'Hạng đăng ký', currentLicense: 'GPLX hiện có', status: 'Trạng thái', classId: 'Lớp', courseId: 'Khóa học', ownerId: 'Người phụ trách', intakeDate: 'Ngày tiếp nhận', classJoinedAt: 'Ngày vào lớp',
  tuitionTotal: 'Tổng học phí', feeSchedule: 'Lịch đóng học phí', extraFees: 'Phí phát sinh', onlineHours: 'Giờ học online', emergencyName: 'Người liên hệ khẩn', emergencyPhone: 'SĐT liên hệ khẩn', branchId: 'Chi nhánh',
  note: 'Ghi chú', province: 'Tỉnh', homeProvince: 'Tỉnh nơi ở', pickupSpot: 'Vị trí đón (học viên báo)', destination: 'Tỉnh điểm đến', contactChannel: 'Kênh liên hệ', profileCode: 'Mã hồ sơ', role: 'Vai trò', workStatus: 'Trạng thái công tác', teacherType: 'Loại giáo viên', modulePermissions: 'Quyền truy cập mục',
  superAdmin: 'Quản trị cấp cao', staffCode: 'Mã nhân sự', jobTitle: 'Chức danh', department: 'Bộ phận', username: 'Tên đăng nhập', active: 'Đang hoạt động', passwordHash: 'Mật khẩu', entityId: 'Mã đối tượng',
  date: 'Ngày', startTime: 'Giờ bắt đầu', endTime: 'Giờ kết thúc', teacherId: 'Giáo viên', vehicleId: 'Xe', studentId: 'Học viên', type: 'Loại', category: 'Hạng mục', content: 'Nội dung', location: 'Địa điểm',
  distance: 'Số km', amount: 'Số tiền', paidDate: 'Ngày thu', method: 'Hình thức', receiptCode: 'Số phiếu thu', collectorId: 'Người thu', plate: 'Biển số', plateNumber: 'Biển số', model: 'Loại xe', name: 'Tên',
  attendanceStatus: 'Điểm danh', sessionId: 'Buổi học', kind: 'Loại', result: 'Kết quả', score: 'Điểm', examDate: 'Ngày thi', title: 'Tiêu đề', description: 'Mô tả', price: 'Giá', fee: 'Phí',
};
export const fieldLabel = (f: string) => { const [a, b] = f.split('.'); return b ? `${FIELD_LABEL[a] ?? a} › ${b}` : FIELD_LABEL[f] ?? f; };

/** Trường là mã tham chiếu tới bảng khác → tên bảng (để hiển thị tên thay vì chỉ số). */
export const REF_FIELD: Record<string, 'staff' | 'student' | 'vehicle' | 'class' | 'course' | 'branch'> = { teacherId: 'staff', ownerId: 'staff', collectorId: 'staff', studentId: 'student', vehicleId: 'vehicle', classId: 'class', courseId: 'course', branchId: 'branch' };
