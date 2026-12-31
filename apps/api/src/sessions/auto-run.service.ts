/**
 * "Chạy tự động toàn bộ" cho người sắp lịch: một lần bấm làm lần lượt đúng các bước thủ công hiện có
 *   1) duyệt lịch lý thuyết cho mọi học viên ĐÃ chọn hình thức,
 *   2) xếp gói thực hành (sân thô, sa hình, DAT) cho mọi học viên đã xong lý thuyết và chưa có buổi sắp tới,
 *   3) ghép rước cho học viên ở tỉnh từ lịch DAT có sẵn,
 * rồi trả báo cáo: đã làm gì, bỏ qua ai và vì sao, còn việc gì phải xử lý tay.
 * Không tạo buổi DAT mới, không đoán hình thức lý thuyết, không gửi Zalo thay người (tin Zalo vẫn vào hàng đợi báo tay).
 */
import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Post } from '@nestjs/common';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { AuditService } from '../common/audit.service';
import { PLAN_MAX_STUDENTS } from '../common/practice-plan';
import { PickupService } from './pickup.service';
import { PracticeService } from './practice.service';
import { SessionsService } from './sessions.service';
import { nowVN } from '../common/time';
import { TheoryService } from './theory.service';

/**
 * Cấu hình trước khi chạy (cửa sổ cấu hình): sanTho = 'config' theo Cấu hình sân thô | 'all' xếp cho mọi học viên | 'none' không xếp sân thô;
 * teacherId / startTime / fromDate = lịch chung cho cả lượt (một thầy, một giờ bắt đầu, ngày bắt đầu); maxStudents = số học viên tối đa mỗi lượt.
 */
export interface AutoRunOptions { theory?: boolean; practice?: boolean; pickup?: boolean; days?: number; sanTho?: 'config' | 'all' | 'none'; teacherId?: number; startTime?: string; fromDate?: string; /** Danh sách nhân viên đã xem và xác nhận: chỉ làm đúng các mục này. Không gửi thì tự tính như trước. */ chot?: { lyThuyet?: { studentId: number; mode: string }[]; thucHanh?: Record<string, any>[] } }
const flag = (v: unknown) => v !== false && v !== 'false' && v !== '0' && v !== 0;
const chunk = <T,>(a: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
/** Số buổi tối đa một lần lưu gói (planConfirm). */
const PLAN_MAX_ITEMS = 400;
/** Phần của một buổi trong gói cần gửi lại khi lưu. */
const slimItem = (i: any) => ({ key: i.key, studentId: i.studentId, category: i.category, date: i.date, start: i.start, end: i.end, teacherId: i.teacherId, vehicleId: i.vehicleId, joinSessionId: i.joinSessionId, group: i.group, seats: i.seats });
const sharedOf = (opts: AutoRunOptions) => ({ ...(Number(opts.teacherId) > 0 ? { teacherId: Number(opts.teacherId) } : {}), ...(/^\d{2}:\d{2}$/.test(String(opts.startTime ?? '')) ? { startTime: String(opts.startTime) } : {}), ...(/^\d{4}-\d{2}-\d{2}$/.test(String(opts.fromDate ?? '')) ? { fromDate: String(opts.fromDate) } : {}) });

@Injectable()
export class AutoRunService {
  constructor(private theory: TheoryService, private practice: PracticeService, private pickup: PickupService, private audit: AuditService, private sessions: SessionsService) {}

  /** Số việc mỗi giai đoạn sẽ xử lý (hiện trước khi bấm chạy). */
  async overview(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const th = await this.theory.pending().catch(() => ({ enabled: false, items: [] as any[] }));
    const thItems = th.enabled ? (th.items as any[]) : [];
    const q = (await this.practice.queue(u, {}).catch(() => ({ items: [] as any[] }))).items as any[];
    const pk = await this.pickup.list(u).catch(() => ({ items: [] as any[] }));
    const pkPending = (pk.items as any[]).filter((x) => !x.planned && x.chieu !== 've' && !x.tuLo);
    return {
      theory: { ready: thItems.filter((x) => x.choice).length, noChoice: thItems.filter((x) => !x.choice).length, enabled: th.enabled },
      practice: { ready: q.filter((x) => !x.upcoming).length, hasUpcoming: q.filter((x) => x.upcoming).length, max: PLAN_MAX_STUDENTS },
      pickup: { waiting: pkPending.length, noDat: pkPending.filter((x) => x.noDat).length },
    };
  }

  /** Xem trước: ai, ngày nào, thầy nào. Không lưu gì và không báo ai. */
  async preview(u: AuthUser, opts: AutoRunOptions = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const days = [7, 14, 21, 30].includes(Number(opts.days)) ? Number(opts.days) : 14, out = {
      lyThuyet: [] as { studentId: number; name: string; mode: string; label: string; first: string; last: string }[], chuaChon: [] as string[],
      thucHanh: [] as Record<string, any>[], boQua: [] as { name: string; reason: string }[], thieu: [] as { name: string; label: string; missing: number }[], conLai: 0, soNgay: days,
      ruoc: [] as { name: string; meta: string; noDat: boolean }[],
    };
    if (flag(opts.theory)) {
      const th: any = await this.theory.pending().catch(() => ({ enabled: false, items: [] }));
      if (th.enabled) for (const x of th.items as any[]) {
        if (!x.choice) { out.chuaChon.push(x.name); continue; }
        const p = th.preview?.[x.choice] ?? {};
        out.lyThuyet.push({ studentId: x.id, name: x.name, mode: x.choice, label: p.label ?? '', first: p.first ?? '', last: p.last ?? '' });
      }
    }
    if (flag(opts.practice)) {
      const ids = ((await this.practice.queue(u, {})).items as any[]).filter((x) => !x.upcoming).map((x) => Number(x.id));
      let part = ids.slice(0, PLAN_MAX_STUDENTS);
      if (part.length) {
        let { plan, days: d } = await this.planFor(u, part, opts, days);
        while (plan.items.length > PLAN_MAX_ITEMS && part.length > 1) { part = part.slice(0, Math.floor((part.length * PLAN_MAX_ITEMS) / plan.items.length)); ({ plan, days: d } = await this.planFor(u, part, opts, days)); }
        out.conLai = ids.length - part.length;   // mỗi lượt một nhóm: nhóm sau phải tính lại theo giờ đã bị nhóm trước chiếm
        out.soNgay = d; out.boQua = plan.skipped.map((x) => ({ name: x.name, reason: x.reason }));
        out.thieu = plan.shortfalls.map((x: any) => ({ name: x.studentName, label: x.label, missing: x.missing }));
        out.thucHanh = plan.items.map((i: any) => ({ ...slimItem(i), studentName: i.studentName, label: i.label, teacherName: i.teacherName ?? '', plate: i.plate ?? '' }));
      }
    }
    if (flag(opts.pickup)) {
      const pk: any = await this.pickup.list(u).catch(() => ({ items: [] }));
      out.ruoc = (pk.items as any[]).filter((x) => !x.planned && x.chieu !== 've' && !x.tuLo).map((x) => ({ name: x.name, meta: `${x.kindLabel} ${String(x.date).split('-').reverse().join('/')}${x.province ? ' · ' + x.province : ''}`, noDat: !!x.noDat }));
    }
    return out;
  }

  /** Tính lịch thực hành cho một nhóm; thiếu giờ trống thì tự nới dần (21, rồi 30 ngày). Không lưu. */
  private async planFor(u: AuthUser, part: number[], opts: AutoRunOptions, days: number) {
    const sanMode = opts.sanTho === 'all' || opts.sanTho === 'none' ? opts.sanTho : 'config', shared = sharedOf(opts);
    const planOpts = (d: number) => ({ studentIds: part, days: d, ...shared, ...(sanMode === 'all' ? { sanThoIds: part } : sanMode === 'none' ? { only: ['sa_hinh', 'duong_truong'] } : {}) });
    let plan = await this.practice.planPreview(u, planOpts(days)), used = days;
    for (const wider of [21, 30]) { if (!plan.shortfalls.length || wider <= days) continue; plan = await this.practice.planPreview(u, planOpts(wider)); used = Math.max(used, wider); }
    return { plan, days: used };
  }

  async run(u: AuthUser, opts: AutoRunOptions = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const doTheory = flag(opts.theory), doPractice = flag(opts.practice), doPickup = flag(opts.pickup);
    const days = [7, 14, 21, 30].includes(Number(opts.days)) ? Number(opts.days) : 14;
    const sanMode = opts.sanTho === 'all' || opts.sanTho === 'none' ? opts.sanTho : 'config';
    const shared = sharedOf(opts), chotLT = Array.isArray(opts.chot?.lyThuyet) ? opts.chot!.lyThuyet! : null, chotTH = Array.isArray(opts.chot?.thucHanh) ? opts.chot!.thucHanh! : null;
    const report = {
      ran: { theory: doTheory, practice: doPractice, pickup: doPickup, days, sanTho: sanMode, ...shared },
      theory: { approved: 0, noChoice: [] as { id: number; name: string }[], failed: [] as { name: string; message: string }[] },
      practice: { students: 0, sessions: 0, days: undefined as number | undefined, skipped: [] as { name: string; reason: string }[], shortfalls: [] as { name: string; label: string; missing: number }[], failed: [] as { name: string; message: string }[], zaloManual: 0 },
      pickup: { assigned: 0, pending: 0 },
      check: { conflicts: [] as string[] },   // kiểm tra lại toàn bộ lịch sắp tới: rỗng nghĩa là không có chỗ nào trùng thầy, xe, học viên
      todo: [] as string[],
    };

    /* 1) Duyệt lý thuyết cho người đã chọn hình thức */
    if (doTheory) {
      const th = await this.theory.pending().catch(() => ({ enabled: false, items: [] as any[] }));
      if (th.enabled) {
        const items = th.items as any[];
        report.theory.noChoice = items.filter((x) => !x.choice).map((x) => ({ id: x.id, name: x.name }));
        const duyet = chotLT ? new Set(chotLT.map((x) => `${Number(x?.studentId)}:${x?.mode}`)) : null;
        const chosen = items.filter((x) => x.choice && (!duyet || duyet.has(`${x.id}:${x.choice}`)));   // học viên đổi hình thức sau lúc xem trước thì không duyệt, để xem lại
        if (chosen.length) {
          const r = await this.theory.approve(u, chosen.map((x) => ({ studentId: x.id, mode: x.choice })));
          const nameOf = new Map(chosen.map((x) => [x.id, x.name]));
          report.theory.approved = r.okCount;
          report.theory.failed = r.results.filter((x) => !x.ok).map((x) => ({ name: nameOf.get(x.studentId) ?? `#${x.studentId}`, message: x.message }));
        }
      }
    }

    /* 2) Xếp gói thực hành cho người đã xong lý thuyết, chưa có buổi sắp tới */
    if (doPractice) {
      const queue = (await this.practice.queue(u, {})).items as any[];
      const ids = queue.filter((x) => !x.upcoming).map((x) => Number(x.id));
      if (chotTH) {   // đúng các buổi đã xem trước; học viên vừa được xếp lịch ở nơi khác thì bỏ qua
        const cho = new Set(ids), items = chotTH.filter((i) => cho.has(Number(i?.studentId))).map(slimItem), ten = new Map(queue.map((x) => [Number(x.id), x.name]));
        const lo = new Set(chotTH.filter((i) => !cho.has(Number(i?.studentId))).map((i) => String(i?.studentName ?? `#${i?.studentId}`)));
        report.practice.skipped.push(...[...lo].map((name) => ({ name, reason: 'Vừa có lịch hoặc không còn chờ xếp, xem lại trên Lịch.' })));
        if (items.length) {
          const done = await this.practice.planConfirm(u, { items });
          report.practice.students = done.students; report.practice.sessions = done.okCount; report.practice.zaloManual = done.manual;
          report.practice.failed.push(...done.results.filter((x) => !x.ok).map((x) => ({ name: String(ten.get(x.studentId) ?? `#${x.studentId}`), message: x.message })));
        }
      } else for (const part of chunk(ids, PLAN_MAX_STUDENTS)) {
        // Thông minh: thử số ngày người dùng chọn trước; thiếu giờ trống thì tự nới dần (21, rồi 30 ngày) để mọi người đủ buổi mà không xếp dài hơn mức cần.
        const { plan, days: used } = await this.planFor(u, part, opts, days);
        if (used > days) report.practice.days = Math.max(report.practice.days ?? 0, used);
        report.practice.skipped.push(...plan.skipped.map((x) => ({ name: x.name, reason: x.reason })));
        report.practice.shortfalls.push(...plan.shortfalls.map((x: any) => ({ name: x.studentName, label: x.label, missing: x.missing })));
        if (!plan.items.length) continue;
        const slim = plan.items.map(slimItem);
        const nameById = new Map(plan.items.map((i: any) => [i.studentId, i.studentName]));
        const done = await this.practice.planConfirm(u, { items: slim });
        report.practice.students += done.students; report.practice.sessions += done.okCount; report.practice.zaloManual += done.manual;
        report.practice.failed.push(...done.results.filter((x) => !x.ok).map((x) => ({ name: String(nameById.get(x.studentId) ?? `#${x.studentId}`), message: x.message })));
      }
    }

    /* 3) Ghép rước từ lịch DAT */
    if (doPickup) { const r = await this.pickup.assignAll(u); report.pickup = { assigned: r.assigned, pending: r.pending }; }

    /* Lưới an toàn: quét lại toàn bộ lịch từ hôm nay, báo mọi chỗ trùng thầy / xe / học viên */
    report.check.conflicts = await this.sessions.findConflicts(nowVN().date);

    /* Việc còn lại phải làm tay */
    const t = report.theory, p = report.practice;
    if (t.noChoice.length) report.todo.push(`${t.noChoice.length} học viên chưa chọn hình thức lý thuyết: chốt hình thức rồi duyệt (Chờ xếp → Duyệt lý thuyết).`);
    if (t.failed.length) report.todo.push(`${t.failed.length} học viên duyệt lý thuyết không được: xem lý do ở bảng.`);
    if (p.shortfalls.length) report.todo.push('Một số học viên còn thiếu buổi vì hết giờ trống: tăng số ngày xem, nhờ giáo viên khai thêm lịch rảnh hoặc xếp tay (Chờ xếp thực hành).');
    if (p.failed.length) report.todo.push(`${p.failed.length} buổi không lưu được (thầy, xe hoặc lịch vừa bị chiếm): xếp lại tay.`);
    if (p.skipped.length) report.todo.push(`${p.skipped.length} học viên bị bỏ qua: xem lý do ở bảng.`);
    if (report.check.conflicts.length) report.todo.unshift(`PHÁT HIỆN ${report.check.conflicts.length} chỗ trùng lịch: xem bảng kiểm tra và sửa ngay trên Lịch.`);
    if (report.pickup.pending) report.todo.push(`${report.pickup.pending} yêu cầu rước chưa ghép được (thiếu điểm đón hoặc chưa có buổi DAT trong ngày): xử lý ở Chờ xếp rước.`);
    if (p.zaloManual || t.approved) report.todo.push('Gửi Zalo cho học viên không dùng app (Chờ xếp → Cần báo Zalo), rồi bấm Đã báo hoặc Đã báo tất cả.');
    await this.audit.log(u, 'update', 'chay-tu-dong', 0, `Chạy tự động: lý thuyết ${t.approved}, thực hành ${p.sessions} buổi cho ${p.students} học viên, rước ${report.pickup.assigned}`);
    return report;
  }
}

@Controller('auto-run')
@OfficeOnly()
export class AutoRunController {
  constructor(private s: AutoRunService) {}
  @Get('overview') overview(@CurrentUser() u: AuthUser) { return this.s.overview(u); }
  @Post('preview') @HttpCode(200) preview(@CurrentUser() u: AuthUser, @Body() b: AutoRunOptions) { return this.s.preview(u, b ?? {}); }
  @Post() run(@CurrentUser() u: AuthUser, @Body() b: AutoRunOptions) { return this.s.run(u, b ?? {}); }
}
