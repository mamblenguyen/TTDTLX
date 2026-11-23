/**
 * Thêm dữ liệu thử cho môi trường phát triển: học viên, lớp, buổi học (đã điểm danh / chưa / hôm nay / sắp tới / vừa đổi lịch),
 * học phí, đơn xin nghỉ, lịch rảnh giáo viên, thông báo, nhận xét, kỳ sát hạch.
 * CHỈ THÊM: không xóa hoặc sửa dữ liệu có sẵn. Dùng lại khóa học, xe, giáo viên, Sắp lịch đang có.
 * Chạy lại an toàn: nếu học viên HV-2611-001 đã có thì bỏ qua.
 * Tài khoản học viên tạo ra: tên đăng nhập = số điện thoại, mật khẩu = SEED_DEMO_PASSWORD trong .env (>= 8 ký tự).
 */
import '../src/env';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

const prisma = new PrismaClient();
const today = nowVN().date;
const ymd = (n: number) => addDays(today, n);
const d = (n: number) => dateToDb(ymd(n));
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

interface Busy { date: string; start: string; end: string; teacher?: number | null; vehicle?: number | null }
const busy: Busy[] = [];
const clash = (b: Busy) => busy.some((x) => x.date === b.date && toMin(b.start) < toMin(x.end) && toMin(x.start) < toMin(b.end) && ((b.teacher && x.teacher === b.teacher) || (b.vehicle && x.vehicle === b.vehicle)));

async function main() {
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password || password.length < 8) throw new Error('Đặt SEED_DEMO_PASSWORD (>= 8 ký tự) trong .env trước khi chạy.');
  if (await prisma.student.findUnique({ where: { profileCode: 'HV-2611-001' } })) return console.log('Dữ liệu thêm đã có, bỏ qua.');
  const hash = hashPassword(password);

  // ---- dữ liệu có sẵn để tái sử dụng ----
  const course = await prisma.course.findFirst({ where: { licenseClass: 'B', title: { contains: 'số sàn' } } }) ?? await prisma.course.findFirst({ where: { licenseClass: 'B' } });
  if (!course) throw new Error('Chưa có khóa học hạng B.');
  const teachers = await prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, orderBy: { id: 'asc' }, take: 2 });
  const sched = await prisma.staff.findFirst({ where: { role: 'sap_lich' }, orderBy: { id: 'asc' } });
  const vehicles = await prisma.vehicle.findMany({ where: { plateNumber: { startsWith: '84A' } }, orderBy: { id: 'asc' } });
  const k1 = await prisma.class.findFirst({ where: { status: 'Đang mở' }, orderBy: { id: 'asc' } });
  if (teachers.length < 1 || !sched || vehicles.length < 1 || !k1) throw new Error('Thiếu giáo viên, Sắp lịch, xe hoặc lớp đang mở để gắn dữ liệu.');
  const [t1, t2 = teachers[0]] = teachers, v1 = vehicles[0], v2 = vehicles[1] ?? vehicles[0], v3 = vehicles[2] ?? vehicles[0];
  const price = Number(course.price) > 0 ? Number(course.price) : 14500000;

  for (const s of await prisma.session.findMany({ where: { date: { gte: d(-10) } } })) busy.push({ date: s.date.toISOString().slice(0, 10), start: s.startTime, end: s.endTime, teacher: s.teacherId, vehicle: s.vehicleId });

  // ---- lớp thứ hai ----
  const k2 = await prisma.class.create({ data: { name: 'K2-11-2026', licenseClass: 'B', courseId: course.id, theoryTeacherId: t2.id, practiceTeacherId: t2.id, status: 'Đang mở', capacity: 25, startDate: d(-12), location: 'Sân tập Nguyễn Văn Linh' } });
  await prisma.classTeacher.createMany({ data: [{ classId: k2.id, staffId: t2.id, kind: 'lt' }, { classId: k2.id, staffId: t2.id, kind: 'th' }] });

  // ---- học viên ----
  const people: [string, string, number][] = [
    ['Nguyễn Minh Quang', 'Nam', 1996], ['Trần Quốc Bảo', 'Nam', 1999], ['Lê Thu Hà', 'Nữ', 1998], ['Phạm Hoàng Long', 'Nam', 1994], ['Võ Ngọc Anh', 'Nữ', 2001],
    ['Đặng Văn Khoa', 'Nam', 1992], ['Bùi Thị Mai', 'Nữ', 1997], ['Hồ Gia Huy', 'Nam', 2000], ['Ngô Thanh Tâm', 'Nữ', 1995], ['Dương Quốc Việt', 'Nam', 1993],
    ['Lý Kim Ngân', 'Nữ', 2002], ['Huỳnh Đức Thịnh', 'Nam', 1991], ['Phan Thị Hương', 'Nữ', 1990], ['Trương Anh Tuấn', 'Nam', 1998], ['Đỗ Mỹ Linh', 'Nữ', 2000],
  ];
  // [lớp, trạng thái, đã đóng (VNĐ), chia đợt]
  const plan: [typeof k1 | typeof k2 | null, string, number][] = [
    [k1, 'Đang học', 5000000], [k1, 'Đang học', 14500000], [k1, 'Đang học', 10000000], [k1, 'Đang học', 0], [k1, 'Đang học', 5000000], [k1, 'Chờ thi', 14500000], [k1, 'Chờ thi', 14500000], [k1, 'Đang học', 5000000],
    [k2, 'Đang học', 5000000], [k2, 'Đang học', 5000000], [k2, 'Đang học', 0], [k2, 'Đang học', 10000000], [k2, 'Bảo lưu', 5000000],
    [null, 'Mới tiếp nhận', 0], [null, 'Mới tiếp nhận', 0],
  ];
  const students: { id: number; name: string; cls: number | null; status: string }[] = [];
  const pays: { studentId: number; amount: number; date: number; method: string; code: string }[] = [];
  for (let i = 0; i < people.length; i++) {
    const [name, gender, year] = people[i], [cls, status, paid] = plan[i], n = i + 1;
    const first = Math.round(price * 0.35 / 1e5) * 1e5, second = Math.round(price * 0.35 / 1e5) * 1e5, third = price - first - second;
    const s = await prisma.student.create({ data: {
      fullName: name, profileCode: `HV-2611-${String(n).padStart(3, '0')}`, licenseClass: 'B', courseId: course.id, classId: cls?.id ?? null, classJoinedAt: cls ? d(-12) : null,
      status, phone: `09123400${String(n).padStart(2, '0')}`, email: null, address: `${10 + n} Đường Lê Lợi, TP. Hồ Chí Minh`, gender, dob: dateToDb(`${year}-0${(n % 9) + 1}-1${n % 9}`),
      cccd: `0792${String(96000000 + n * 137)}`.slice(0, 12), intakeDate: d(-20 - n), tuitionTotal: price, ownerId: sched.id,
      feeSchedule: [{ date: ymd(-18), amount: first }, { date: ymd(-3 + (n % 4) * 5), amount: second }, { date: ymd(25), amount: third }],
    } });
    students.push({ id: s.id, name, cls: cls?.id ?? null, status });
    if (paid > 0) {
      const parts = paid >= price ? [first, second, third] : paid >= first + second ? [first, second] : [first];
      parts.forEach((amount, k) => pays.push({ studentId: s.id, amount, date: -18 + k * 7, method: k % 2 ? 'Chuyển khoản' : 'Tiền mặt', code: `PT-2611-${String(n).padStart(2, '0')}${k + 1}` }));
    }
  }
  for (const p of pays) await prisma.payment.create({ data: { receiptCode: p.code, studentId: p.studentId, amount: p.amount, paidDate: d(p.date), method: p.method, collectorId: sched.id } });
  // tài khoản đăng nhập cho 4 học viên đầu
  for (const s of students.slice(0, 4)) await prisma.account.create({ data: { username: `09123400${String(students.indexOf(s) + 1).padStart(2, '0')}`, passwordHash: hash, role: 'hoc_vien', entityId: s.id } });

  const inK1 = students.filter((s) => s.cls === k1.id && s.status === 'Đang học' || s.cls === k1.id && s.status === 'Chờ thi'), inK2 = students.filter((s) => s.cls === k2.id && s.status === 'Đang học');
  const dat = [students[0], students[1], students[2], students[3]];

  // ---- buổi học ----
  type Att = [studentId: number, status: 'co_mat' | 'vang', hours: number, km: number, result?: string, note?: string];
  interface SessionIn { day: number; start: string; end: string; type: 'Lý thuyết' | 'Thực hành'; cat: string; teacher: typeof t1; vehicle?: typeof v1; cls: number; student?: number; km?: number; content: string; place: string; att?: Att[]; history?: any }
  const made: { id: number; cls: number }[] = [];
  const create = async (x: SessionIn) => {
    const b: Busy = { date: ymd(x.day), start: x.start, end: x.end, teacher: x.teacher.id, vehicle: x.vehicle?.id };
    if (clash(b)) { console.log(`Bỏ qua buổi ${b.date} ${x.start} (trùng giáo viên/xe).`); return null; }
    busy.push(b);
    const s = await prisma.session.create({ data: { classId: x.cls, teacherId: x.teacher.id, vehicleId: x.vehicle?.id ?? null, studentId: x.student ?? null, date: d(x.day), startTime: x.start, endTime: x.end, type: x.type, category: x.cat, content: x.content, location: x.place, km: x.km ?? 0, allocationMode: x.student ? 'individual' : null, completed: !!x.att, history: x.history ?? undefined, participants: x.student ? { create: [{ studentId: x.student, kind: 'participant' }] } : undefined } });
    for (const [sid, st, hours, km, result, note] of x.att ?? []) await prisma.attendance.create({ data: { sessionId: s.id, studentId: sid, attendanceStatus: st, hours: st === 'co_mat' ? hours : 0, distanceKm: st === 'co_mat' ? km : 0, result: result ?? null, note: note ?? null, checkedAt: new Date() } });
    made.push({ id: s.id, cls: x.cls });
    return s;
  };
  const room = 'Phòng học 1';
  const allK1 = (hours: number): Att[] => inK1.map((s, i) => [s.id, i === 3 ? 'vang' : 'co_mat', hours, 0]);
  const allK2 = (hours: number): Att[] => inK2.map((s, i) => [s.id, i === 2 ? 'vang' : 'co_mat', hours, 0]);

  // 7 ngày qua: đã điểm danh
  await create({ day: -7, start: '18:00', end: '20:00', type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t1, cls: k1.id, content: 'Biển báo và sa hình', place: room, att: allK1(2) });
  await create({ day: -6, start: '18:00', end: '20:00', type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t2, cls: k2.id, content: 'Quy tắc giao thông', place: room, att: allK2(2) });
  await create({ day: -5, start: '07:00', end: '08:00', type: 'Thực hành', cat: 'sa_hinh', teacher: t1, vehicle: v1, cls: k1.id, student: students[0].id, content: 'Sa hình: xuất phát, dừng, đỗ', place: 'Sân tập', att: [[students[0].id, 'co_mat', 1, 0, 'can_luyen', 'Nhả côn còn giật, cần luyện thêm']] });
  await create({ day: -5, start: '08:00', end: '09:00', type: 'Thực hành', cat: 'sa_hinh', teacher: t1, vehicle: v1, cls: k1.id, student: students[1].id, content: 'Sa hình: ghép xe', place: 'Sân tập', att: [[students[1].id, 'co_mat', 1, 0, 'dat', 'Làm tốt, giữ vô lăng ổn định']] });
  await create({ day: -3, start: '07:00', end: '09:00', type: 'Thực hành', cat: 'duong_truong', teacher: t1, vehicle: v2, cls: k1.id, student: students[2].id, km: 40, content: 'Đường trường DAT', place: 'Quốc lộ 51', att: [[students[2].id, 'co_mat', 2, 40, 'dat', 'Quan sát tốt']] });
  await create({ day: -2, start: '07:00', end: '08:00', type: 'Thực hành', cat: 'sa_hinh', teacher: t2, vehicle: v3, cls: k2.id, student: inK2[0]?.id, content: 'Sa hình: lùi chuồng', place: 'Sân tập', att: inK2[0] ? [[inK2[0].id, 'co_mat', 1, 0, 'dat']] : undefined });
  // đã diễn ra nhưng CHƯA điểm danh (để thử màn hình điểm danh)
  await create({ day: -1, start: '07:00', end: '09:00', type: 'Thực hành', cat: 'duong_truong', teacher: t1, vehicle: v1, cls: k1.id, student: students[4].id, km: 35, content: 'Đường trường DAT', place: 'Quốc lộ 51' });
  await create({ day: -1, start: '18:00', end: '20:00', type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t2, cls: k2.id, content: 'Kỹ thuật lái xe an toàn', place: room });
  await create({ day: 0, start: '06:30', end: '08:00', type: 'Thực hành', cat: 'sa_hinh', teacher: t1, vehicle: v2, cls: k1.id, student: students[3].id, content: 'Sa hình: tiến lùi hình chữ Z', place: 'Sân tập' });
  // hôm nay và sắp tới
  await create({ day: 0, start: '13:00', end: '15:00', type: 'Thực hành', cat: 'duong_truong', teacher: t2, vehicle: v1, cls: k2.id, student: inK2[1]?.id, km: 30, content: 'Đường trường DAT', place: 'Quốc lộ 51' });
  await create({ day: 0, start: '18:00', end: '20:00', type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t1, cls: k1.id, content: 'Cấu tạo và sửa chữa cơ bản', place: room });
  for (const [day, start, end, st, vh, t] of [[1, '07:00', '08:00', students[0], v1, t1], [1, '08:00', '09:00', students[1], v1, t1], [2, '07:00', '09:00', students[2], v2, t1], [3, '09:00', '10:00', students[4], v1, t1], [4, '07:00', '08:00', students[7], v3, t1]] as const) {
    await create({ day, start, end, type: 'Thực hành', cat: day === 2 ? 'duong_truong' : 'sa_hinh', teacher: t, vehicle: vh, cls: k1.id, student: st.id, km: day === 2 ? 40 : 0, content: day === 2 ? 'Đường trường DAT' : 'Sa hình', place: 'Sân tập' });
  }
  for (const [day, start, end, cls, t, content] of [[2, '18:00', '20:00', k2.id, t2, 'Quy tắc giao thông'], [4, '18:00', '20:00', k1.id, t1, 'Đạo đức người lái xe'], [6, '18:00', '20:00', k2.id, t2, 'Biển báo đường bộ'], [9, '18:00', '20:00', k1.id, t1, 'Ôn tập sát hạch lý thuyết']] as const)
    await create({ day, start, end, type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t, cls, content, place: room });
  for (const [day, start, end, st, vh] of [[5, '07:00', '08:00', inK2[0], v2], [5, '08:00', '09:00', inK2[1], v2], [7, '07:00', '09:00', students[1], v1], [8, '13:00', '15:00', students[0], v1]] as const)
    if (st) await create({ day, start, end, type: 'Thực hành', cat: 'sa_hinh', teacher: st.cls === k2.id ? t2 : t1, vehicle: vh, cls: st.cls!, student: st.id, content: 'Sa hình', place: 'Sân tập' });

  // buổi VỪA ĐỔI LỊCH (hiện ở thẻ "Lịch vừa thay đổi")
  const stamp = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600e3).toISOString();
  const changed = async (day: number, from: { day: number; start: string; end: string; t?: number; v?: number }, to: SessionIn, who: string, ago: number) => {
    await create({ ...to, history: [{ at: stamp(ago), from: { ngay: ymd(from.day), gio_bat_dau: from.start, gio_ket_thuc: from.end, giao_vien_id: from.t ?? to.teacher.id, xe_id: from.v ?? to.vehicle?.id ?? 0 }, to: { ngay: ymd(to.day), gio_bat_dau: to.start, gio_ket_thuc: to.end, giao_vien_id: to.teacher.id, xe_id: to.vehicle?.id ?? 0 }, by: who }] });
    void day;
  };
  await changed(0, { day: 3, start: '13:00', end: '14:00' }, { day: 3, start: '14:00', end: '15:00', type: 'Thực hành', cat: 'sa_hinh', teacher: t1, vehicle: v2, cls: k1.id, student: students[5].id, content: 'Sa hình', place: 'Sân tập' }, sched.fullName, 20);
  await changed(0, { day: 5, start: '07:00', end: '09:00', v: v1.id }, { day: 5, start: '07:00', end: '09:00', type: 'Thực hành', cat: 'duong_truong', teacher: t1, vehicle: v3, cls: k1.id, student: students[6].id, km: 35, content: 'Đường trường DAT', place: 'Quốc lộ 51' }, t1.fullName, 8);
  await changed(0, { day: 10, start: '18:00', end: '20:00' }, { day: 11, start: '18:00', end: '20:00', type: 'Lý thuyết', cat: 'ly_thuyet', teacher: t2, cls: k2.id, content: 'Ôn tập lý thuyết', place: room }, 'Quản trị', 3);

  // ---- đơn của học viên, lịch rảnh giáo viên ----
  await prisma.request.createMany({ data: [
    { studentId: students[0].id, requestType: 'leave', dateFrom: d(2), dateTo: d(2), reason: 'Bận việc gia đình, xin nghỉ buổi học ngày hôm đó.', status: 'pending' },
    { studentId: students[7].id, requestType: 'leave', dateFrom: d(4), dateTo: d(5), reason: 'Đi công tác xa, không về kịp.', status: 'pending' },
    { studentId: students[12].id, requestType: 'reserve', dateFrom: d(3), dateTo: d(45), reason: 'Xin bảo lưu do sức khỏe.', status: 'pending' },
  ] });
  await prisma.teacherSlot.createMany({ data: [
    { teacherId: t2.id, slotType: 'unavailable', dateFrom: d(3), dateTo: d(4), timeFrom: '07:00', timeTo: '17:00', status: 'pending', reason: 'Việc gia đình', createdBy: t2.id },
    { teacherId: t1.id, slotType: 'unavailable', dateFrom: d(12), dateTo: d(12), timeFrom: '07:00', timeTo: '12:00', status: 'approved', reason: 'Khám sức khỏe định kỳ', createdBy: t1.id, reviewedBy: sched.id },
  ] });

  // ---- nhận xét, kỳ sát hạch ----
  const firstSession = made[2]?.id ?? 0;
  await prisma.studentFeedback.createMany({ data: [
    { studentId: students[0].id, sessionId: firstSession, teacherId: t1.id, feedbackDate: d(-5), content: 'Nhả côn còn giật, cần luyện thêm bài xuất phát.', completionStatus: 'Cần luyện thêm' },
    { studentId: students[1].id, sessionId: made[3]?.id ?? 0, teacherId: t1.id, feedbackDate: d(-5), content: 'Ghép xe tốt, giữ vô lăng ổn định.', completionStatus: 'Hoàn thành' },
    { studentId: students[2].id, sessionId: made[4]?.id ?? 0, teacherId: t1.id, feedbackDate: d(-3), content: 'Quan sát tốt, giữ tốc độ đều trên đường trường.', completionStatus: 'Hoàn thành' },
  ] });
  const ex = await prisma.examSession.create({ data: { examDate: d(20), location: 'Trung tâm sát hạch lái xe', data: { hoc_vien_ids: [students[5].id, students[6].id], exam_parts: ['ly_thuyet', 'mo_phong', 'sa_hinh', 'duong_truong'] } } });
  void ex;

  // ---- thông báo ----
  const accts = await prisma.account.findMany({ where: { username: { in: ['09123400' + '01', '09123400' + '02'] } } });
  const hv1 = accts.find((a) => a.username.endsWith('01'))?.entityId ?? students[0].id;
  await prisma.notification.createMany({ data: [
    { recipientRole: 'admin', recipientId: 0, notificationType: 'request', title: 'Đơn xin nghỉ mới', message: `${students[0].name} xin nghỉ buổi học ngày ${ymd(2)}.`, sourceKey: 'seed-more-admin-leave' },
    { recipientRole: 'giao_vien', recipientId: t1.id, notificationType: 'schedule', title: 'Lịch dạy được đổi', message: `Buổi ${ymd(3)} của ${students[5].name} đổi sang 14:00–15:00.`, sourceKey: 'seed-more-gv1-change' },
    { recipientRole: 'giao_vien', recipientId: t1.id, notificationType: 'reminder', title: 'Nhắc buổi dạy ngày mai', message: 'Bạn có 2 buổi thực hành vào 07:00 và 08:00.', sourceKey: 'seed-more-gv1-remind' },
    { recipientRole: 'sap_lich', recipientId: sched.id, notificationType: 'request', title: 'Đơn cần duyệt', message: `${students[7].name} xin nghỉ ${ymd(4)} đến ${ymd(5)}.`, sourceKey: 'seed-more-sl-leave' },
    { recipientRole: 'hoc_vien', recipientId: hv1, notificationType: 'schedule', title: 'Lịch thực hành mới', message: `Bạn có buổi thực hành sa hình lúc 07:00 ngày ${ymd(1)}.`, sourceKey: 'seed-more-hv1-schedule' },
    { recipientRole: 'hoc_vien', recipientId: hv1, notificationType: 'debt', title: 'Nhắc học phí còn thiếu', message: 'Bạn còn đợt học phí đã đến hạn. Vui lòng thanh toán sớm.', sourceKey: 'seed-more-hv1-debt' },
  ] });

  console.log(`Đã thêm: 1 lớp (K2-11-2026), ${students.length} học viên, ${pays.length} phiếu thu, ${made.length} buổi học, 3 đơn, 2 lịch rảnh giáo viên, 3 nhận xét, 1 kỳ sát hạch, 6 thông báo.`);
  console.log('Tài khoản học viên (mật khẩu = SEED_DEMO_PASSWORD): 0912340001, 0912340002, 0912340003, 0912340004');
}
main().finally(() => prisma.$disconnect());
