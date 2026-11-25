import { Injectable, Logger, Module, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { AttendanceService } from '../sessions/attendance.service';
import { SessionsModule } from '../sessions/sessions.module';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { INSTALLMENT_MARKS, daysUntil, isoWeekKey, isoWeekday, studentCanBeReminded, teacherCanBeReminded } from '../common/notify-delivery';
import { scheduleBalance } from '../common/fee-schedule';
import { paidAmount } from '../common/student-rules';
import { createHash } from 'node:crypto';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** Giờ chạy việc hằng ngày (giờ Việt Nam). Mặc định 18:00 để "nhắc lịch ngày mai" đến vào buổi tối thay vì nửa đêm; đặt JOBS_DAILY_AT=HH:MM để đổi. */
export function dailyAt(raw: string | undefined = process.env.JOBS_DAILY_AT): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
  const h = m ? Number(m[1]) : 18, mi = m ? Number(m[2]) : 0;
  return h <= 23 && mi <= 59 ? [h, mi] : [18, 0];
}
/** Số mili giây từ `now` đến lần chạy kế tiếp lúc h:mi giờ Việt Nam (luôn lớn hơn 0). */
export function msUntilNext(now: number, h: number, mi: number): number {
  const vn = new Date(now + 7 * 3600e3), next = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), h, mi) - 7 * 3600e3;
  return (next > now ? next : next + 86400e3) - now;
}
/** Chạy bù khi khởi động chỉ trong giờ ban ngày (07:00–21:00) để khởi động lại ban đêm không làm điện thoại rung. */
export const catchUpAllowed = (now: number) => { const h = new Date(now + 7 * 3600e3).getUTCHours(); return h >= 7 && h < 21; };

/**
 * Tác vụ chạy nền hằng ngày (thay cho wp_schedule_event 'dtlx_qldt_daily_event' + quét hết hạn lúc init).
 * Mọi thông báo có khóa nguồn (source_key) duy nhất nên chạy lại / chạy bù sau khi máy chủ tắt không gửi trùng.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('Jobs');
  private timers: NodeJS.Timeout[] = [];
  constructor(private prisma: PrismaService, private notify: NotifyService, private attendance: AttendanceService) {}

  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    // Chạy bù sau khi khởi động (an toàn nhờ khóa nguồn) nhưng chỉ ban ngày, rồi mỗi ngày vào giờ đã đặt (mặc định 18:00 giờ Việt Nam).
    if (catchUpAllowed(Date.now())) this.timers.push(setTimeout(() => void this.runDaily(), 30_000));
    const [h, mi] = dailyAt();
    const schedule = () => {
      this.timers.push(setTimeout(() => { void this.runDaily(); schedule(); }, msUntilNext(Date.now(), h, mi)));
    };
    schedule();
  }
  onApplicationShutdown() { for (const t of this.timers) clearTimeout(t); }

  /** Chạy toàn bộ việc hằng ngày; mỗi việc độc lập, lỗi một việc không chặn việc khác. */
  async runDaily(today = nowVN().date) {
    const out: Record<string, number> = {};
    for (const [name, fn] of [['classReminders', () => this.classReminders(today)], ['debtReminders', () => this.debtReminders(today)], ['installmentReminders', () => this.installmentReminders(today)], ['expiryScan', () => this.expiryScan(today)]] as const) {
      try { out[name] = await fn(); } catch (e: any) { this.log.error(`${name}: ${e?.message ?? e}`); out[name] = -1; }
    }
    this.log.log('Việc hằng ngày: ' + JSON.stringify(out));
    return out;
  }

  /** Nhắc lịch học ngày mai: học viên của buổi + giáo viên phụ trách. Trả số thông báo mới. */
  async classReminders(today: string) {
    const tomorrow = addDays(today, 1), sessions = await this.prisma.session.findMany({ where: { date: dateToDb(tomorrow) }, include: { class: { select: { name: true } } } });
    let n = 0;
    for (const s of sessions) {
      const members = (await this.attendance.membersOf(s.id));
      const ids = members.map((m: any) => m.id as number).sort((a: number, b: number) => a - b);
      const title = 'Nhắc lịch học ngày mai', body = `Lớp ${s.class?.name ?? ''} có buổi ${s.type || ''} vào ${tomorrow} ${s.startTime}-${s.endTime}.`;
      const source = 'reminder-' + s.id + '-' + md5(JSON.stringify([tomorrow, s.startTime, s.endTime, s.teacherId ?? 0, s.classId ?? 0, s.type, ids]));
      const st = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } })).map((x) => [x.id, x.status]));
      for (const id of ids) if (studentCanBeReminded(st.get(id) ?? '') && await this.fresh(() => this.notify.send('hoc_vien', id, 'reminder', title, body, `${source}-hv-${id}`))) n++;
      if (s.teacherId) {
        const t = await this.prisma.staff.findUnique({ where: { id: s.teacherId }, select: { workStatus: true } });
        if (t && teacherCanBeReminded(t.workStatus) && await this.fresh(() => this.notify.send('giao_vien', s.teacherId!, 'reminder', title, body, `${source}-gv-${s.teacherId}`))) n++;
      }
    }
    return n;
  }

  /** Nhắc học phí còn nợ: mỗi thứ Hai một lần. */
  async debtReminders(today: string) {
    if (isoWeekday(today) !== 1) return 0;
    let n = 0;
    for (const s of await this.prisma.student.findMany({ where: { status: { notIn: ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'] } } })) {
      const paid = await this.paid(s), total = Number(s.tuitionTotal);
      if (total <= paid) continue;
      const body = `Học viên: ${s.fullName}\n${s.profileCode ? 'Mã hồ sơ: ' + s.profileCode + '\n' : ''}Bạn còn nợ ${num(total - paid)} VNĐ học phí. Vui lòng liên hệ trung tâm để đóng học phí.`;
      if (await this.fresh(() => this.notify.send('hoc_vien', s.id, 'debt', 'Nhắc học phí còn thiếu', body, `debt-${s.id}-${isoWeekKey(today)}`))) n++;
    }
    return n;
  }

  /** Nhắc hạn đóng từng đợt: trước 3 ngày, đúng hạn, trễ 1 và 7 ngày. */
  async installmentReminders(today: string) {
    let n = 0;
    for (const s of await this.prisma.student.findMany({ where: { status: { notIn: ['Nghỉ', 'Lưu trữ'] } } })) {
      if (!studentCanBeReminded(s.status)) continue;
      const rows = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], await this.paid(s), today);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.remaining <= 0 || !r.date) continue; // đợt chưa định ngày: không nhắc hạn
        const days = daysUntil(today, r.date);
        if (!INSTALLMENT_MARKS.includes(days)) continue;
        const key = `installment-${s.id}-${sha(JSON.stringify([r.date, r.amount, i, days]))}`.slice(0, 191);
        if (await this.fresh(() => this.notify.send('hoc_vien', s.id, 'installment', 'Nhắc hạn đóng học phí', `Đợt hạn ${r.date} còn ${num(r.remaining)} VNĐ.`, key))) n++;
      }
    }
    return n;
  }

  /** Quét giấy tờ/giấy phép hết hạn trong 30 ngày tới (xe, giáo viên, học viên, tài liệu hồ sơ). */
  async expiryScan(today: string) {
    const limit = addDays(today, 30), lim = dateToDb(limit);
    let n = 0;
    const emit = async (kind: string, ownerId: number, label: string, date: string, name: string, own: 'hoc_vien' | 'giao_vien' | null, ownerActive: boolean) => {
      if (!ownerActive || !date || date > limit) return;
      const key = md5(`${kind}|${ownerId}|${label}|${date}`), title = (date < today ? 'Đã hết hạn: ' : 'Sắp hết hạn: ') + label, body = `${name} — hạn ${date}`;
      if (await this.fresh(() => this.notify.send('admin', 0, 'expiry', title, body, key))) n++;
      if (own && await this.fresh(() => this.notify.send(own, ownerId, 'expiry', title, body, key + '-own'))) n++;
    };
    for (const v of await this.prisma.vehicle.findMany({ where: { OR: [{ inspectionExpiry: { lte: lim } }, { insuranceExpiry: { lte: lim } }, { permitExpiry: { lte: lim } }] } })) {
      for (const [label, d] of [['Kiểm định xe', v.inspectionExpiry], ['Bảo hiểm xe', v.insuranceExpiry], ['Giấy phép xe tập lái', v.permitExpiry]] as const) await emit('xe', v.id, label, dbToDate(d), v.plateNumber, null, true);
    }
    for (const t of await this.prisma.staff.findMany({ where: { permitExpiry: { lte: lim } } })) await emit('gv', t.id, 'Giấy phép dạy thực hành', dbToDate(t.permitExpiry), t.fullName, 'giao_vien', teacherCanBeReminded(t.workStatus));
    const students = await this.prisma.student.findMany({ select: { id: true, fullName: true, status: true, data: true } });
    for (const s of students) { const d = (s.data as any) ?? {}; if (d.gks_han) await emit('hv', s.id, 'Giấy khám sức khỏe', String(d.gks_han), s.fullName, 'hoc_vien', studentCanBeReminded(s.status)); }
    const docs = await this.prisma.document.findMany({ where: { expiryDate: { lte: lim, not: null }, status: { in: ['valid', 'expired'] } } });
    for (const d of docs) {
      const owner = d.ownerType === 'student' ? await this.prisma.student.findUnique({ where: { id: d.ownerId }, select: { status: true } }).then((x) => !!x && studentCanBeReminded(x.status))
        : d.ownerType === 'teacher' ? await this.prisma.staff.findUnique({ where: { id: d.ownerId }, select: { workStatus: true } }).then((x) => !!x && teacherCanBeReminded(x.workStatus)) : !!(await this.prisma.vehicle.findUnique({ where: { id: d.ownerId }, select: { id: true } }));
      const date = dbToDate(d.expiryDate), key = md5(`document|${d.id}|${date}`), title = (date < today ? 'Đã hết hạn: ' : 'Sắp hết hạn: ') + d.documentType;
      if (owner && date <= limit && await this.fresh(() => this.notify.send('admin', 0, 'expiry', title, `${d.ownerType} #${d.ownerId} — hạn ${date}`, key))) n++;
    }
    return n;
  }

  private async paid(s: { id: number; data: any }) {
    const a = await this.prisma.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } }), d = (s.data as any) ?? {};
    return paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy);
  }

  private fresh(send: () => Promise<boolean>) { return send(); }
}

@Module({ imports: [SessionsModule], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
