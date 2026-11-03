// Nạp đúng bộ dữ liệu mẫu xuất hiện trong ảnh chụp của "Tài liệu mô tả hệ thống QLDT" để đối chiếu giao diện từng trang.
// CHỈ chạy vào database có tên kết thúc bằng "_test" (xóa sạch rồi nạp lại). Dùng: node scripts/seed-report-sample.mjs
// Cần: đã `npx nest build` (dùng hashPassword từ apps/api/dist) và .env có DATABASE_URL_TEST, mật khẩu UI_PASSWORD.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

for (const l of readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const url = process.env.DATABASE_URL_TEST;
if (!url || !/_test$/.test(decodeURIComponent(new URL(url).pathname.slice(1)))) throw new Error('DATABASE_URL_TEST phải trỏ tới database *_test.');
process.env.DATABASE_URL = url;
const PW = process.env.UI_PASSWORD; if (!PW) throw new Error('Đặt UI_PASSWORD (mật khẩu các tài khoản mẫu).');
const req = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = req('@prisma/client');
const { hashPassword } = req('./dist/auth/auth.service.js');
const prisma = new PrismaClient();

const tables = (await prisma.$queryRawUnsafe("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'")).map((r) => r.t ?? r.TABLE_NAME);
await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0');
for (const t of tables) await prisma.$executeRawUnsafe('TRUNCATE TABLE `' + t + '`');
await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1');

const d = (s) => new Date(s + 'T00:00:00Z');
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/* ---- nhân sự: thứ tự id = admin, sắp lịch, gv1, gv2 (như ảnh danh sách nhân viên) ---- */
const mk = async (fullName, role, username, phone, extra = {}) => {
  const s = await prisma.staff.create({ data: { fullName, role, phone, ...extra } });
  await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
  return s.id;
};
const admin = await mk('Nguyễn Văn Quản Trị', 'admin', 'admin', '0901000001', { superAdmin: true });
const saplich = await mk('Trần Thị Sắp Lịch', 'sap_lich', 'saplich', '0901000002');
const gv1 = await mk('Lê Văn Hùng', 'giao_vien', 'gv1', '0901000003', { teacherType: 'Thực hành', specialty: 'Thực hành sa hình, đường trường', licenseClasses: 'B', staffCode: 'NS-GV1', permitNo: 'GP-001', permitExpiry: d('2028-12-31') });
const gv2 = await mk('Phạm Thị Lan', 'giao_vien', 'gv2', '0901000004', { teacherType: 'Lý thuyết', specialty: 'Luật giao thông, cấu tạo sửa chữa', staffCode: 'NS-GV2' });

/* ---- khóa học, lớp ---- */
const course = await prisma.course.create({ data: { title: 'Khóa B số tự động', licenseClass: 'B', price: 11800000, status: 'publish', curriculum: [], data: { status: 'open' } } });
const H = 'Khai giảng hàng tháng', T8 = 'Khai giảng tháng 8/2026';
for (const [title, lic, price, sch] of [['Học và thi sát hạch hạng A1', 'A1', 280000, H], ['Học và thi sát hạch hạng A', 'A', 1500000, H], ['Học và thi sát hạch B số tự động', 'B', 16000000, H], ['Học và thi sát hạch B số sàn', 'B', 15500000, H], ['Học và thi sát hạch C1', 'C1', 17400000, H], ['Nâng hạng B lên C', 'C', 12300000, H], ['Nâng hạng B/C1 lên D2', 'D2', 14000000, H], ['Nâng hạng C lên D2', 'D2', 13000000, T8], ['Nâng hạng C lên D', 'D', 16000000, H], ['Nâng hạng D2 lên D', 'D', 15000000, T8], ['Nâng hạng C lên CE', 'CE', 18000000, H]]) await prisma.course.create({ data: { title, licenseClass: lic, price, status: 'publish', curriculum: [], data: { schedule: sch, status: 'Đang tuyển sinh' } } });
const cls = await prisma.class.create({ data: { name: 'B-2611 Cần Thơ', licenseClass: 'B', courseId: course.id, status: 'Đang mở', capacity: 30, startDate: d('2026-10-14'), location: 'Sân tập Cần Thơ', theoryTeacherId: gv2, practiceTeacherId: gv1, data: { exam_parts: ['ly_thuyet', 'sa_hinh', 'duong_truong'], curriculum_mode: 1, gio_lt: 0, gio_th: 0, gio_mp: 0, km_th: 0 } } });
await prisma.classTeacher.createMany({ data: [{ classId: cls.id, staffId: gv2, kind: 'lt' }, { classId: cls.id, staffId: gv1, kind: 'th' }] });

/* ---- 6 học viên (mới nhất ở trên) ---- */
const people = [
  ['Nguyễn Minh Anh', 'Đang học', 5000000], ['Trần Quốc Bảo', 'Đang học', 6000000], ['Lê Thị Cẩm', 'Chờ thi', 7000000],
  ['Phạm Đức Dũng', 'Mới tiếp nhận', 0], ['Võ Thanh Em', 'Bảo lưu', 0], ['Đặng Hoài Phúc', 'Đã duyệt hồ sơ', 0],
];
const students = [];
for (let i = 0; i < people.length; i++) {
  const [name, status, paid] = people[i], n = i + 1;
  const s = await prisma.student.create({ data: {
    fullName: name, profileCode: 'HS-26000' + n, classId: cls.id, courseId: course.id, licenseClass: 'B', status, ownerId: saplich, phone: '091200000' + n, address: 'Phường Cái Khế, Ninh Kiều, Cần Thơ',
    dob: d('2001-02-1' + n), gender: i % 2 ? 'Nữ' : 'Nam', cccd: '09220100000' + n, intakeDate: d('2026-10-2' + n),
    tuitionTotal: 11800000, data: { gks_so: 'GKS' + n, gks_han: '2027-08-30' } } });
  students.push(s.id);
  if (paid) await prisma.payment.create({ data: { receiptCode: `PT-2026102${2 + i}-000${n}`, studentId: s.id, amount: paid, paidDate: d('2026-10-2' + (3 + i)), method: 'Tiền mặt', collectorId: saplich } });
}

/* ---- sát hạch: 2 lượt, 1 đạt (tỷ lệ 50%) ---- */
const ex = await prisma.examSession.create({ data: { examDate: d('2026-10-30'), location: 'Trung tâm sát hạch Cần Thơ' } });
await prisma.examResult.createMany({ data: [{ examSessionId: ex.id, studentId: students[2], overallResult: 'dat', attemptNo: 1 }, { examSessionId: ex.id, studentId: students[1], overallResult: 'khong_dat', attemptNo: 1 }] });

/* ---- buổi học 8 ngày tới: 18:00–20:00 Lý thuyết, 07:00–09:00 Thực hành ---- */
for (let k = 0; k < 4; k++) {
  const date = d(addDays(today, k));
  await prisma.session.create({ data: { classId: cls.id, teacherId: gv2, date, startTime: '18:00', endTime: '20:00', type: 'Lý thuyết', category: 'ly_thuyet' } });
  await prisma.session.create({ data: { classId: cls.id, teacherId: gv1, date, startTime: '07:00', endTime: '09:00', type: 'Thực hành', category: 'sa_hinh' } });
}

/* ---- đơn chờ xử lý: học bù (Trần Quốc Bảo), xin nghỉ (Nguyễn Minh Anh), giáo viên xin nghỉ (Lê Văn Hùng 13/11) ---- */
await prisma.request.create({ data: { studentId: students[0], requestType: 'leave', dateFrom: d(addDays(today, 5)), dateTo: d(addDays(today, 5)), reason: 'Việc gia đình', status: 'pending' } });
await prisma.request.create({ data: { studentId: students[1], requestType: 'makeup', dateFrom: d(addDays(today, 6)), dateTo: d(addDays(today, 6)), reason: 'Học bù buổi vắng', status: 'pending' } });
await prisma.teacherSlot.create({ data: { teacherId: gv1, slotType: 'unavailable', dateFrom: d('2026-11-13'), dateTo: d('2026-11-13'), timeFrom: '07:00', timeTo: '11:00', status: 'pending', reason: 'Xin nghỉ', createdBy: gv1 } });

console.log('Đã nạp dữ liệu mẫu báo cáo vào', decodeURIComponent(new URL(url).pathname.slice(1)), '— tài khoản: admin, saplich, gv1, gv2 (mật khẩu = UI_PASSWORD).');
await prisma.$disconnect();
