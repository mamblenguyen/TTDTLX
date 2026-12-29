import { BadRequestException, Body, Controller, Get, Injectable, Logger, Module, OnApplicationBootstrap, OnApplicationShutdown, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { DEFAULT_SCHEDULE, JOB_KEYS, JOB_LABEL, JobKey, ScheduleConfig, dayWord, dueNow, normalizeSchedule, parseHvIds, scheduleErrors } from '../common/notify-schedule';
import { AttendanceService } from '../sessions/attendance.service';
import { SessionsModule } from '../sessions/sessions.module';
import { TheoryService } from '../sessions/theory.service';
import { PracticeService } from '../sessions/practice.service';
import { ProgressAlertService } from './progress-alert.service';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { INSTALLMENT_MARKS, daysUntil, isoWeekKey, isoWeekday, studentCanBeReminded, teacherCanBeReminded } from '../common/notify-delivery';
import { scheduleBalance } from '../common/fee-schedule';
import { paidAmount } from '../common/student-rules';
import { createHash } from 'node:crypto';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
export const SCHEDULE_KEY = 'notify_schedule';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** Giờ chạy việc hằng ngày (giờ Việt Nam). Mặc định 18:00 để "nhắc lịch ngày mai" đến vào buổi tối thay vì nửa đêm; đặt JOBS_DAILY_AT=HH:MM để đổi. */
export function dailyAt(raw: string | undefined = process.env.JOBS_DAILY_AT): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
  const h = m ? Number(m[1]) : 18, mi = m ? Number(m[2]) : 0;
  return h <= 23 && mi <= 59 ? [h, mi] : [18, 0];
}
/** Giờ chạy việc buổi sáng (giờ Việt Nam), mặc định 08:00; đặt JOBS_MORNING_AT=HH:MM để đổi. Dùng cho nhắc duyệt lịch lý thuyết vào thứ Hai. */
export function morningAt(raw: string | undefined = process.env.JOBS_MORNING_AT): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
  const h = m ? Number(m[1]) : 8, mi = m ? Number(m[2]) : 0;
  return h <= 23 && mi <= 59 ? [h, mi] : [8, 0];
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
  constructor(private prisma: PrismaService, private notify: NotifyService, private attendance: AttendanceService, private theory: TheoryService, private settings: SettingsService, private practice: PracticeService, private progressAlert: ProgressAlertService) {}

  /** Cấu hình lịch gửi: giá trị đã lưu ở Cài đặt; chưa lưu thì dùng mặc định (giờ nhắc lịch theo biến môi trường JOBS_DAILY_AT / JOBS_MORNING_AT như trước). */
  async scheduleConfig(): Promise<ScheduleConfig> {
    const [dh, dm] = dailyAt(), [mh, mm] = morningAt(), hm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const base: ScheduleConfig = { ...DEFAULT_SCHEDULE,
      classReminder: { ...DEFAULT_SCHEDULE.classReminder, time: hm(dh, dm) }, debt: { ...DEFAULT_SCHEDULE.debt, time: hm(dh, dm) },
      installment: { ...DEFAULT_SCHEDULE.installment, time: hm(dh, dm) }, expiry: { ...DEFAULT_SCHEDULE.expiry, time: hm(dh, dm) },
      theoryApproval: { ...DEFAULT_SCHEDULE.theoryApproval, time: hm(mh, mm) } };
    return normalizeSchedule(await this.settings.get(SCHEDULE_KEY, null), base);
  }
  async saveSchedule(u: AuthUser, body: unknown) {
    const errs = scheduleErrors(body);
    if (errs.length) throw new BadRequestException(errs.join(' '));
    const rawOnly = (body as any)?.progressAlert?.chiHoSo;
    if (rawOnly !== undefined && String(rawOnly ?? '').trim() && !parseHvIds(rawOnly).length) throw new BadRequestException('"Chỉ áp cho hồ sơ" không có mã hợp lệ (chỉ gồm chữ và số, cách nhau dấu phẩy). Để trống nếu muốn áp cho mọi học viên.');
    const cfg = normalizeSchedule(body, await this.scheduleConfig());
    if (cfg.progressAlert.zaloNhanVien !== 'tat' && !cfg.progressAlert.baoNhanVien) throw new BadRequestException('Muốn báo nhân viên qua Zalo thì phải bật "báo người phụ trách" (tin Zalo được lấy từ tin gộp gửi người phụ trách).');
    await this.settings.set(u, SCHEDULE_KEY, cfg);
    return cfg;
  }

  private lastRun: Partial<Record<JobKey, string>> = {};

  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    // Mỗi phút xem việc nào đến giờ (theo cấu hình ở Cài đặt, đổi giờ có hiệu lực ngay, không cần khởi động lại). Chạy bù khi
    // khởi động lại chỉ trong giờ ban ngày; mọi thông báo có khóa nguồn nên chạy lại không gửi trùng.
    this.timers.push(setTimeout(() => void this.tick(), 30_000));
    this.timers.push(setInterval(() => void this.tick(), 60_000));
  }
  onApplicationShutdown() { for (const t of this.timers) clearTimeout(t); }

  /** Chạy các việc đã đến giờ. Lỗi một việc không chặn việc khác, không làm sập tiến trình. */
  async tick(nowMs = Date.now()) {
    let cfg: ScheduleConfig;
    try { cfg = await this.scheduleConfig(); } catch (e: any) { this.log.error(`Không đọc được lịch gửi: ${e?.message ?? e}`); return []; }
    const now = nowVN(new Date(nowMs)), ran: JobKey[] = [];
    for (const key of JOB_KEYS) {
      const c = cfg[key];
      if (!c.enabled || !dueNow(c.time, now, this.lastRun[key], catchUpAllowed(nowMs))) continue;
      this.lastRun[key] = now.date;
      try { const n = await this.runJob(key, cfg, now.date); this.log.log(`${JOB_LABEL[key]}: ${n}`); ran.push(key); } catch (e: any) { this.log.error(`${key}: ${e?.message ?? e}`); }
    }
    return ran;
  }

  /** Chạy một việc theo cấu hình (cũng dùng để chạy tay khi cần). */
  runJob(key: JobKey, cfg: ScheduleConfig, today = nowVN().date): Promise<number> {
    switch (key) {
      case 'classReminder': return this.classReminders(today, cfg.classReminder.daysBefore);
      case 'theoryApproval': return this.theory.mondayReminders(today, cfg.theoryApproval.weekday);
      case 'practiceReady': return this.practice.readyNotifications(today).then(async (n) => n + (await this.practice.proposeSanTho(today)));
      case 'debt': return this.debtReminders(today, cfg.debt.weekday);
      case 'installment': return this.installmentReminders(today, cfg.installment.marks);
      case 'expiry': return this.expiryScan(today, cfg.expiry.withinDays);
      case 'progressAlert': return this.progressAlert.run(today, cfg.progressAlert);
    }
  }

  /** Chạy tất cả các việc ngay (không xét giờ / ngày trong tuần đã đặt ở việc tuần). Dùng cho chạy tay. */
  async runDaily(today = nowVN().date) {
    // Giữ tên kết quả như trước (classReminders, debtReminders, …) để nơi gọi / kiểm thử cũ không đổi.
    const NAME: Record<JobKey, string> = { classReminder: 'classReminders', debt: 'debtReminders', installment: 'installmentReminders', expiry: 'expiryScan', theoryApproval: 'theoryApproval', practiceReady: 'practiceReady', progressAlert: 'progressAlert' };
    const cfg = await this.scheduleConfig(), out: Record<string, number> = {};
    for (const key of JOB_KEYS) { try { out[NAME[key]] = await this.runJob(key, cfg, today); } catch (e: any) { this.log.error(`${key}: ${e?.message ?? e}`); out[NAME[key]] = -1; } }
    this.log.log('Chạy tất cả việc nhắc: ' + JSON.stringify(out));
    return out;
  }

  /** Nhắc lịch học (trước `daysBefore` ngày): học viên của buổi + giáo viên phụ trách. Trả số thông báo mới. */
  async classReminders(today: string, daysBefore = 1) {
    const tomorrow = addDays(today, daysBefore), when = dayWord(daysBefore), When = when[0].toUpperCase() + when.slice(1), sessions = await this.prisma.session.findMany({ where: { date: dateToDb(tomorrow) }, include: { class: { select: { name: true } } } });
    let n = 0;
    for (const s of sessions) {
      const members = (await this.attendance.membersOf(s.id));
      const ids = members.map((m: any) => m.id as number).sort((a: number, b: number) => a - b);
      const title = `Nhắc lịch học ${when}`, body = s.classId ? `Lớp ${s.class?.name ?? ''} có buổi ${s.type || ''} vào ${tomorrow} ${s.startTime}-${s.endTime}.` : `${When} (${tomorrow}) bạn có buổi ${s.type || 'học'} ${s.startTime}-${s.endTime}${s.location ? ' · ' + s.location : ''}. Vào ứng dụng bấm "Xác nhận tham gia" để báo bạn sẽ đến học.`;
      const source = (s.classId ? 'reminder-' : 'theory-reminder-') + s.id + '-' + md5(JSON.stringify([tomorrow, s.startTime, s.endTime, s.teacherId ?? 0, s.classId ?? 0, s.type, ids]));
      const st = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } })).map((x) => [x.id, x.status]));
      for (const id of ids) {
        if (!studentCanBeReminded(st.get(id) ?? '')) continue;
        // Buổi lý thuyết: mỗi học viên một link xác nhận riêng (bấm khi đến giờ học, không cần đăng nhập).
        const link = s.classId ? '' : await this.theory.confirmUrl(id).catch(() => '');
        const text = link ? body.replace('Vào ứng dụng bấm "Xác nhận tham gia" để báo bạn sẽ đến học.', 'Bấm vào link này để xác nhận bạn sẽ tham gia: ' + link) : body;
        if (await this.fresh(() => this.notify.send('hoc_vien', id, 'reminder', title, text, `${source}-hv-${id}`))) n++;
      }
      if (s.teacherId) {
        const t = await this.prisma.staff.findUnique({ where: { id: s.teacherId }, select: { workStatus: true } });
        if (t && teacherCanBeReminded(t.workStatus) && await this.fresh(() => this.notify.send('giao_vien', s.teacherId!, 'reminder', title, body, `${source}-gv-${s.teacherId}`))) n++;
      }
    }
    return n;
  }

  /** Nhắc học phí còn nợ: mỗi tuần một lần vào thứ đã đặt (mặc định thứ Hai). */
  async debtReminders(today: string, weekday = 1) {
    if (isoWeekday(today) !== weekday) return 0;
    let n = 0;
    for (const s of await this.prisma.student.findMany({ where: { status: { notIn: ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'] } } })) {
      if (s.status === 'Mới tiếp nhận') continue;   // hồ sơ mới: chưa nhắc học phí
      const paid = await this.paid(s), total = Number(s.tuitionTotal);
      if (total <= paid) continue;
      const dated = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today).filter((r) => r.date);
      if (dated.length && !dated.some((r) => r.remaining > 0 && r.date <= today)) continue;   // chưa tới hạn đợt nào: không nhắc tổng nợ
      const body = `Học viên: ${s.fullName}\n${s.profileCode ? 'Mã hồ sơ: ' + s.profileCode + '\n' : ''}Bạn còn nợ ${num(total - paid)} VNĐ học phí. Vui lòng liên hệ trung tâm để đóng học phí.`;
      if (await this.fresh(() => this.notify.send('hoc_vien', s.id, 'debt', 'Nhắc học phí còn thiếu', body, `debt-${s.id}-${isoWeekKey(today)}`))) n++;
    }
    return n;
  }

  /** Nhắc hạn đóng từng đợt theo các mốc ngày đã đặt (mặc định: trước 3 ngày, đúng hạn, trễ 1 và 7 ngày). */
  async installmentReminders(today: string, marks: number[] = INSTALLMENT_MARKS) {
    let n = 0;
    for (const s of await this.prisma.student.findMany({ where: { status: { notIn: ['Nghỉ', 'Lưu trữ'] } } })) {
      if (!studentCanBeReminded(s.status) || s.status === 'Mới tiếp nhận') continue;
      const rows = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], await this.paid(s), today);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.remaining <= 0 || !r.date) continue; // đợt chưa định ngày: không nhắc hạn
        const days = daysUntil(today, r.date);
        if (!marks.includes(days)) continue;
        const key = `installment-${s.id}-${sha(JSON.stringify([r.date, r.amount, i, days]))}`.slice(0, 191);
        if (await this.fresh(() => this.notify.send('hoc_vien', s.id, 'installment', 'Nhắc hạn đóng học phí', `Đợt hạn ${r.date} còn ${num(r.remaining)} VNĐ.`, key))) n++;
      }
    }
    return n;
  }

  /** Quét giấy tờ/giấy phép hết hạn trong 30 ngày tới (xe, giáo viên, học viên, tài liệu hồ sơ). */
  async expiryScan(today: string, withinDays = 30) {
    const limit = addDays(today, withinDays), lim = dateToDb(limit);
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

@Controller('notify-schedule')
export class NotifyScheduleController {
  constructor(private jobs: JobsService, private audit: AuditService, private alerts: ProgressAlertService) {}
  /** Xem trước (chỉ đọc): học viên đang chậm tiến độ theo các ngưỡng đã lưu, để biết sẽ báo cho ai trước khi bật. */
  /** Gửi thử (xem ProgressAlertService.sendTest): chỉ cho các hồ sơ trong "Chỉ áp cho hồ sơ" đã lưu; ô trống thì từ chối. */
  @Post('progress-test') @StaffOnly() @Access('cai-dat') async progressTest(@CurrentUser() u: AuthUser) {
    const r = await this.alerts.sendTest((await this.jobs.scheduleConfig()).progressAlert);
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, 'Gửi thử cảnh báo tiến độ').catch(() => undefined);
    return r;
  }
  @Get('progress-preview') @StaffOnly() @Access('cai-dat') async progressPreview() { return this.alerts.preview((await this.jobs.scheduleConfig()).progressAlert); }
  @Get() @StaffOnly() @Access('cai-dat') async get() { return { config: await this.jobs.scheduleConfig(), labels: JOB_LABEL }; }
  @Put() @StaffOnly() @Access('cai-dat') async save(@CurrentUser() u: AuthUser, @Body() b: any) {
    const config = await this.jobs.saveSchedule(u, b);
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, 'Lịch gửi thông báo');
    return { message: 'Đã lưu lịch gửi thông báo. Có hiệu lực ngay, không cần khởi động lại.', config, labels: JOB_LABEL };
  }
}

@Module({ imports: [SessionsModule], controllers: [NotifyScheduleController], providers: [JobsService, ProgressAlertService], exports: [JobsService] })
export class JobsModule {}
