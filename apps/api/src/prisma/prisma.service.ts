import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { getRequestContext, recordChange } from '../common/request-context';
import { kickPickup } from '../common/pickup-kick';
import { TRACKED_MODELS, diffRecord, snapshotChanges } from '../common/change-diff';
import { kickProfileSheet, kickSheetSync } from '../common/sheet-kick';

/** Bảng có cột branch_id trực tiếp. */
export const BRANCH_MODELS = ['Student', 'Class', 'Session', 'Vehicle', 'RentalVehicle', 'Payment', 'ExamSession', 'ExamResult', 'FinanceEntry', 'Obligation', 'RevenueEntry', 'BankTransaction', 'ZaloTask'] as const;
const DIRECT = new Set<string>(BRANCH_MODELS);
const KICK_MODELS = new Set(['Session', 'SessionParticipant', 'TeacherSlot']);   // buổi học hoặc khung nghỉ đổi → đồng bộ Google Sheet
const PICKUP_MODELS = new Set(['Session', 'SessionParticipant', 'ExamResult', 'ExamSession']);   // buổi học / đợt thi đổi → đối chiếu chuyến rước
const SESSION_WRITES = new Set(['create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert']);
/** Bảng không có branch_id: lọc theo khóa ngoại tới bảng cha (nạp danh sách id của cha một lần cho mỗi request). `orZero`: id = 0 nghĩa là "không gắn với cha" → vẫn cho xem. */
type Parent = 'student' | 'session' | 'vehicle' | 'rentalVehicle' | 'rentalOrder';
const VIA: Record<string, { field: string; parent: Parent; orZero?: boolean; ownerType?: string }> = {
  Attendance: { field: 'sessionId', parent: 'session' }, SessionParticipant: { field: 'sessionId', parent: 'session' }, QrToken: { field: 'sessionId', parent: 'session' },
  Request: { field: 'studentId', parent: 'student' }, Contract: { field: 'studentId', parent: 'student' }, StudentFeedback: { field: 'studentId', parent: 'student' },
  VehicleCost: { field: 'vehicleId', parent: 'vehicle' }, VehicleMaintenance: { field: 'vehicleId', parent: 'vehicle' }, Asset: { field: 'vehicleId', parent: 'vehicle', orZero: true },
  RentalOrder: { field: 'vehicleId', parent: 'rentalVehicle', orZero: true }, RentalMovement: { field: 'orderId', parent: 'rentalOrder' },
  Document: { field: 'ownerId', parent: 'student', ownerType: 'student' }, PrivateFile: { field: 'ownerId', parent: 'student', ownerType: 'student' },
};
const PARENT_MODEL: Record<Parent, string> = { student: 'student', session: 'session', vehicle: 'vehicle', rentalVehicle: 'rentalVehicle', rentalOrder: 'rentalOrder' };
const READ_MANY = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany']);
const READ_UNIQUE = new Set(['findUnique', 'findUniqueOrThrow', 'update', 'delete']);

const and = (where: any, cond: any) => (where && Object.keys(where).length ? { AND: [where, cond] } : cond);
/** Với thao tác theo khóa duy nhất, khóa phải nằm ở cấp ngoài cùng: giữ nguyên `where`, thêm điều kiện vào AND. */
const andUnique = (where: any, cond: any) => ({ ...where, AND: [...(where?.AND ? [].concat(where.AND) : []), cond] });

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  /** Cầu ngắt: lọc theo chi nhánh bị lỗi hai lần liên tiếp thì tự tắt (và ghi lại lỗi để trang Chi nhánh cảnh báo). */
  static branchFilterError = '';
  private failures = 0;

  constructor() {
    super();
    // Ghi nhận thay đổi dữ liệu (cũ → mới) của các bảng nghiệp vụ trong request, để dòng nhật ký kế tiếp có chi tiết "đổi gì, từ gì sang gì".
    this.$use(async (params, next) => {
      const model = params.model as string | undefined;
      if (!model || !TRACKED_MODELS.has(model) || !['create', 'update', 'delete'].includes(params.action) || !getRequestContext()) return next(params);
      const delegate = (this as any)[model.charAt(0).toLowerCase() + model.slice(1)];
      const before: Record<string, unknown> | null = params.action === 'create' ? null : await delegate.findUnique({ where: params.args?.where }).catch(() => null);
      const res = await next(params);
      try {
        const id = Number((res as any)?.id ?? before?.id ?? 0);
        const changes = params.action === 'update' ? diffRecord(before, params.args?.data ?? {}) : params.action === 'create' ? snapshotChanges(res as any, 'to') : snapshotChanges(before, 'from');
        if (changes.length || params.action !== 'update') recordChange({ model, id, action: params.action as 'create' | 'update' | 'delete', changes });
      } catch { /* nhật ký chi tiết không được làm hỏng thao tác chính */ }
      return res;
    });
    // Buổi học (hoặc danh sách học viên của buổi) vừa đổi ở BẤT KỲ đâu → báo đồng bộ Google Sheet (không làm gì nếu chưa bật; tự gom nhiều thay đổi liên tiếp).
    this.$use(async (params, next) => {
      const res = await next(params);
      if (PICKUP_MODELS.has(params.model as string) && SESSION_WRITES.has(params.action)) kickPickup();   // đối chiếu chuyến rước học viên tỉnh
      if (KICK_MODELS.has(params.model as string) && SESSION_WRITES.has(params.action)) kickSheetSync();
      else if ((params.model === 'Attendance' || params.model === 'Payment' || params.model === 'Student') && SESSION_WRITES.has(params.action)) kickProfileSheet();
      return res;
    });
    this.$use(async (params, next) => {
      const ctx = getRequestContext(), scope = ctx?.branch;
      if (!scope || !params.model || PrismaService.branchFilterError) return next(params);
      const model = params.model as string;
      try {
        // ----- ghi lịch sử mỗi lần đổi ngày/giờ/giáo viên/xe của buổi học (để người xếp lịch thấy lịch nào vừa đổi) -----
        if (model === 'Session' && params.action === 'update' && params.args?.data && !('history' in params.args.data) && ['date', 'startTime', 'endTime', 'teacherId', 'vehicleId'].some((k) => k in params.args.data)) await this.trackScheduleChange(params, ctx!.actor ?? '');
        // ----- ghi: bản ghi mới gắn chi nhánh -----
        if (DIRECT.has(model) && (params.action === 'create' || params.action === 'createMany')) {
          const rows = params.action === 'create' ? [params.args.data] : Array.isArray(params.args.data) ? params.args.data : [params.args.data];
          for (const d of rows) if (d && d.branchId === undefined) d.branchId = await this.inheritBranch(model, d, scope.current);
        }
        if (scope.ids === null) return next(params);
        const ids = scope.ids;
        if (DIRECT.has(model)) {
          // Buổi lý thuyết chung (không thuộc lớp nào) dùng chung cho mọi chi nhánh: một thầy, một link, mọi học viên.
          const cond = model === 'Session' ? { OR: [{ branchId: { in: ids } }, { classId: null, type: 'Lý thuyết' }] } : { branchId: { in: ids } };
          if (READ_MANY.has(params.action)) params.args = { ...(params.args ?? {}), where: and(params.args?.where, cond) };
          else if (READ_UNIQUE.has(params.action)) params.args = { ...params.args, where: andUnique(params.args.where, cond) };
        } else if (VIA[model] && (READ_MANY.has(params.action) || READ_UNIQUE.has(params.action))) {
          const v = VIA[model], allowed = await this.parentIds(v.parent, ids);
          const inCond = { [v.field]: { in: allowed } };
          const cond = v.ownerType ? { OR: [{ ownerType: { not: v.ownerType } }, { ownerType: v.ownerType, ...inCond }] } : v.orZero ? { OR: [{ [v.field]: 0 }, inCond] } : inCond;
          if (READ_MANY.has(params.action)) params.args = { ...(params.args ?? {}), where: and(params.args?.where, cond) };
          else params.args = { ...params.args, where: andUnique(params.args.where, cond) };
        }
      } catch (e) { this.tripBreaker(e); }
      try {
        const r = await next(params); this.failures = 0;
        // Bản ghi cha vừa được tạo trong chính request này (vd. buổi học mới) → bỏ danh sách id cha đã nạp, để các thao tác sau trên bản ghi con không bị lọc sót.
        if ((params.action === 'create' || params.action === 'createMany') && ctx?.cache) { const p = model.charAt(0).toLowerCase() + model.slice(1) + ':'; for (const k of Object.keys(ctx.cache)) if (k.startsWith(p)) delete ctx.cache[k]; }
        return r;
      }
      catch (e: any) {
        // Lỗi cú pháp/schema do bộ lọc (không phải lỗi dữ liệu): hai lần liên tiếp thì tắt lọc.
        const msg = String(e?.message ?? ''); // chỉ tính lỗi do chính điều kiện chi nhánh gây ra (không tắt lọc vì dữ liệu người dùng nhập sai)
        if (scope.ids !== null && /branch_?id/i.test(msg) && /Unknown argument|Unknown field|P2009|P2012|P2022/.test(msg)) { if (++this.failures >= 2) PrismaService.branchFilterError = String(e.message).slice(0, 500); }
        throw e;
      }
    });
  }

  /** Thêm một mục vào `sessions.history` khi ngày/giờ/giáo viên/xe thực sự đổi. Định dạng chung với đổi lịch do học viên đề nghị: {at, from, to, by}. */
  private async trackScheduleChange(params: any, actor: string) {
    const prev: any = await (this as any).session.findFirst({ where: params.args.where, select: { date: true, startTime: true, endTime: true, teacherId: true, vehicleId: true, history: true } }).catch(() => null);
    if (!prev) return;
    const iso = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : null);
    const d = params.args.data, pick = (k: string, old: any) => (k in d ? (d[k] && typeof d[k] === 'object' && !(d[k] instanceof Date) && 'set' in d[k] ? d[k].set : d[k]) : old);
    const from = { ngay: iso(prev.date), gio_bat_dau: prev.startTime ?? '', gio_ket_thuc: prev.endTime ?? '', giao_vien_id: prev.teacherId ?? 0, xe_id: prev.vehicleId ?? 0 };
    const to = { ngay: iso(pick('date', prev.date)), gio_bat_dau: pick('startTime', prev.startTime) ?? '', gio_ket_thuc: pick('endTime', prev.endTime) ?? '', giao_vien_id: pick('teacherId', prev.teacherId) ?? 0, xe_id: pick('vehicleId', prev.vehicleId) ?? 0 };
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    const hist = Array.isArray(prev.history) ? prev.history : [];
    params.args.data = { ...d, history: [...hist, { at: new Date().toISOString(), from, to, by: actor }] };
  }

  private tripBreaker(e: unknown) { if (++this.failures >= 2) PrismaService.branchFilterError = String((e as any)?.message ?? e).slice(0, 500); }

  /** Chi nhánh của bản ghi con kế thừa từ cha: buổi học ← lớp; phiếu thu, kết quả sát hạch ← học viên; còn lại ← chi nhánh đang chọn. */
  private async inheritBranch(model: string, d: any, current: number): Promise<number> {
    const raw = this as any;
    const from = model === 'Session' && d.classId ? ['class', d.classId] : (model === 'Payment' || model === 'ExamResult') && d.studentId ? ['student', d.studentId] : null;
    if (from) { const row = await raw[from[0] as string].findFirst({ where: { id: Number(from[1]) }, select: { branchId: true } }).catch(() => null); if (row) return row.branchId; }
    return current;
  }

  /** Danh sách id của bảng cha thuộc phạm vi chi nhánh (nạp một lần mỗi request, giữ trong ngữ cảnh). */
  private async parentIds(parent: Parent, ids: number[]): Promise<number[]> {
    const ctx = getRequestContext()!, key = parent + ':' + ids.join(',');
    ctx.cache ??= {};
    if (ctx.cache[key]) return ctx.cache[key];
    const raw = this as any;
    let out: number[];
    if (parent === 'rentalOrder') {
      const veh = await this.parentIds('rentalVehicle', ids);
      out = (await raw.rentalOrder.findMany({ where: { OR: [{ vehicleId: 0 }, { vehicleId: { in: veh } }] }, select: { id: true } })).map((r: any) => r.id);
    } else out = (await raw[PARENT_MODEL[parent]].findMany({ where: { branchId: { in: ids } }, select: { id: true } })).map((r: any) => r.id);
    return (ctx.cache[key] = out.length ? out : [-1]);
  }

  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }
}
