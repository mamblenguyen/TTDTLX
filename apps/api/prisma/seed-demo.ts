/**
 * Dữ liệu MẪU để thao tác thử trên database chính (chỉ THÊM, không xóa/sửa dữ liệu có sẵn).
 * Mọi bản ghi mẫu có "(mẫu)" trong tên, tài khoản có tiền tố "_mau". Chạy lại nhiều lần an toàn (bỏ qua nếu đã có).
 * Mật khẩu các tài khoản mẫu: biến SEED_DEMO_PASSWORD trong .env (>= 8 ký tự).
 */
import '../src/env';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

const prisma = new PrismaClient();
const d = (n: number) => dateToDb(addDays(nowVN().date, n));

async function main() {
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password || password.length < 8) throw new Error('Đặt SEED_DEMO_PASSWORD (>= 8 ký tự) trong .env trước khi chạy.');
  if (await prisma.account.findUnique({ where: { username: 'gv_mau' } })) return console.log('Dữ liệu mẫu đã có, bỏ qua.');
  const hash = hashPassword(password);

  const course = await prisma.course.create({ data: { title: 'Hạng B số sàn (mẫu)', licenseClass: 'B', price: 14500000, hoursTheory: 136, hoursPractice: 84, kmPractice: 810, status: 'publish', curriculum: [
    { id: 'mau_lt', ten: 'Lý thuyết', loai: 'ly_thuyet', so_luong: 10, toi_da: 0, don_vi: 'buoi', gio_kem: 0, ap_dung_tu: [], bat_buoc: true, ghi_chu: '' },
    { id: 'mau_sh', ten: 'Thực hành sa hình', loai: 'sa_hinh', so_luong: 8, toi_da: 0, don_vi: 'buoi', gio_kem: 0, ap_dung_tu: [], bat_buoc: true, ghi_chu: '' },
    { id: 'mau_dt', ten: 'Thực hành đường trường (DAT)', loai: 'duong_truong', so_luong: 10, toi_da: 0, don_vi: 'buoi', gio_kem: 0, ap_dung_tu: [], bat_buoc: true, ghi_chu: '' },
  ] } });
  const vehicle = await prisma.vehicle.create({ data: { plateNumber: '51A-000.01', name: 'Xe tập lái B (mẫu)', vehicleType: 'Số sàn', licenseClass: 'B', inspectionExpiry: d(300), insuranceExpiry: d(300), permitExpiry: d(300) } });
  const teacher = await prisma.staff.create({ data: { fullName: 'Giáo viên (mẫu)', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B', workStatus: 'Đang làm việc', permitNo: 'MAU-001', permitExpiry: d(400) } });
  const sched = await prisma.staff.create({ data: { fullName: 'Sắp lịch (mẫu)', role: 'sap_lich', workStatus: 'Đang làm việc' } });
  await prisma.account.createMany({ data: [
    { username: 'gv_mau', passwordHash: hash, role: 'giao_vien', entityId: teacher.id },
    { username: 'sl_mau', passwordHash: hash, role: 'sap_lich', entityId: sched.id },
  ] });
  const cls = await prisma.class.create({ data: { name: 'B-01 (mẫu)', licenseClass: 'B', courseId: course.id, theoryTeacherId: teacher.id, practiceTeacherId: teacher.id, status: 'Đang mở', capacity: 20, startDate: d(-14), location: 'Sân tập (mẫu)' } });
  await prisma.classTeacher.createMany({ data: [{ classId: cls.id, staffId: teacher.id, kind: 'lt' }, { classId: cls.id, staffId: teacher.id, kind: 'th' }] });

  const mk = (n: number, name: string, extra: any = {}) => prisma.student.create({ data: { fullName: name, profileCode: `MAU-${String(n).padStart(3, '0')}`, licenseClass: 'B', courseId: course.id, classId: cls.id, classJoinedAt: d(-14), status: 'Đang học', ownerId: sched.id,
    phone: `09000000${n}0`, address: 'TP. Hồ Chí Minh (mẫu)', gender: n % 2 ? 'Nam' : 'Nữ', dob: dateToDb(`199${n}-05-10`), cccd: `07920000000${n}`, intakeDate: d(-20), tuitionTotal: 14500000, ...extra } });
  const a = await mk(1, 'Nguyễn Văn A (mẫu)'); const b = await mk(2, 'Trần Thị B (mẫu)');
  await prisma.student.create({ data: { fullName: 'Lê Văn C (mẫu)', profileCode: 'MAU-003', licenseClass: 'B', status: 'Mới tiếp nhận', phone: '0900000030', intakeDate: d(-1), ownerId: sched.id } });
  await prisma.account.create({ data: { username: 'hv_mau', passwordHash: hash, role: 'hoc_vien', entityId: a.id } });
  await prisma.payment.create({ data: { receiptCode: 'PT-MAU-0001', studentId: a.id, amount: 5000000, paidDate: d(-10), method: 'Tiền mặt', collectorId: sched.id } });

  const ses = (date: number, start: string, end: string, type: string, category: string, studentId: number | null) => prisma.session.create({ data: { classId: cls.id, teacherId: teacher.id, vehicleId: type === 'Thực hành' ? vehicle.id : null, studentId, date: d(date), startTime: start, endTime: end, type, category, content: '(mẫu)', allocationMode: studentId ? 'individual' : null, participants: studentId ? { create: [{ studentId, kind: 'participant' }] } : undefined } });
  await ses(1, '08:00', '10:00', 'Lý thuyết', 'ly_thuyet', null);
  await ses(2, '09:00', '10:00', 'Thực hành', 'sa_hinh', a.id);
  await ses(2, '10:00', '11:00', 'Thực hành', 'sa_hinh', b.id);
  console.log('Đã tạo dữ liệu mẫu: 1 khóa, 1 xe, 1 lớp, 3 học viên, 2 nhân sự, 3 buổi học. Tài khoản: gv_mau, sl_mau, hv_mau.');
}
main().finally(() => prisma.$disconnect());
