/**
 * Xếp rước học viên tỉnh theo tuyến DAT (đợt 2-3, 27/12/2026). Học viên tỉnh giữ ngày học đã chọn; trung tâm tìm hoặc mở tuyến DAT đi tỉnh đó:
 *  a) buổi DAT có điểm đến = tỉnh;  b) buổi DAT tuyến mở (chưa ghi điểm đến) → đặt tuyến khi ghép (pickup.service);
 *  c) không có buổi nào → gợi ý xếp BUỔI DAT MỚI cho học viên đang chờ DAT (đúng hạng thầy dạy, còn thiếu km), điểm đến = tỉnh, rồi ghép;
 *  d) không có thầy / xe → gợi ý ngày gần nhất có xe; học viên vẫn giữ ngày đã chọn (cờ "Ngày này chưa có xe rước").
 * Mọi bước đổi tuyến / tạo buổi đều do nhân viên bấm. Ở đây còn: cảnh báo rước lúc học viên đặt / đổi buổi (`ruoc_canh_bao`),
 * nhãn "Có xe đưa đón" cho khung giờ và tra "ngày nào có xe" cho n8n.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Param, ParseIntPipe, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { addDays, isDate, nowVN, toMinutes } from '../common/time';
import { PickupKind, RUOC_CANH_BAO_TEXT, needsPickup, noPickup, shiftEnd, suggestExtra } from '../common/pickup';
import { SAN_THO_BLOCKS, startTimesFor } from '../common/practice';
import { PickupService, Candidate, EvalCache, ReqLike, newEvalCache, metaOf } from './pickup.service';
import { PracticeService } from './practice.service';
import { SessionsService } from './sessions.service';
import { pickupCode } from './pickup-info';

/** Thời lượng buổi DAT mới xếp kèm rước (phút), chưa gồm thời gian đi rước. */
export const NEW_DAT_MINUTES = 120;
/** Chuyến đi được tính là "có xe" cho học viên khi đón trong ngày học hoặc trước tối đa bấy nhiêu ngày. */
export const RIDE_NEAR_DAYS = 1;
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống (rước học viên tỉnh)', username: 'xep-ruoc', superAdmin: true, modulePermissions: null } as any;

export interface NewDatOption { studentId: number; studentName: string; license: string; kmLeft: number; nightLeft: number; teacherId: number; teacherName: string; vehicleId: number; plate: string; date: string; start: string; end: string; busyUntil: string; night: boolean }
export interface RuocCanhBao { can_ruoc: boolean; co_chuyen: boolean | null; co_chuyen_ve: boolean | null; loi_nhan: string | null }

@Injectable()
export class PickupRouteService {
  constructor(private prisma: PrismaService, private pickup: PickupService, private practice: PracticeService, private sessions: SessionsService) {}

  /** Học viên cần rước (có tỉnh, không ghi "Không rước"). */
  private async provinceOf(studentId: number): Promise<string> {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { province: true, data: true } });
    return st && needsPickup(st.province) && !noPickup(st.data) ? String(st.province).trim() : '';
  }

  /**
   * Bước c: học viên đang chờ DAT (còn thiếu km ≥ tuyến khứ hồi) + khung giờ thầy, xe trống trong ngày, sao cho:
   * chặng đi về tới trung tâm trước giờ học ≥ 15 phút; chặng về xuất phát (hết giờ học DAT) không sớm hơn giờ học xong. Chặng về ưu tiên buổi tối cho người thiếu giờ đêm.
   */
  async newDatOptions(u: AuthUser, like: ReqLike, limit = 6): Promise<NewDatOption[]> {
    const date = like.chieu === 've' ? (like.veHomSau ? addDays(like.learnDate, 1) : like.learnDate) : like.learnDate;
    if (date <= nowVN().date) return [];
    const extra = suggestExtra(like.province, false), routeKm = this.pickup.routeKm(like.province), needs = new Map<number, { km: number; night: number }>();
    // giờ bắt đầu hợp lệ của buổi DAT mới
    const okStart = (start: string) => {
      const s = toMinutes(start), lessonEnd = s + NEW_DAT_MINUTES, busy = lessonEnd + extra;
      if (busy > 23 * 60 + 59) return false;
      if (like.chieu === 'di') return !like.learnStart || date !== like.learnDate || busy + 15 <= toMinutes(like.learnStart);
      return !like.learnEnd || date !== like.learnDate || lessonEnd >= toMinutes(like.learnEnd);
    };
    const queue = (await this.practice.queue(u, {})).items.filter((x: any) => x.needs.some((n: any) => n.loai === 'duong_truong') && x.id !== like.studentId);
    const scored: { x: any; km: number; night: number }[] = [];
    for (const x of queue) { const n = await this.pickup.needOf(needs, x.id); if (n.km >= routeKm) scored.push({ x, km: n.km, night: n.night }); }
    // chặng về: ưu tiên người còn thiếu giờ đêm; luôn ưu tiên người chưa có buổi sắp tới
    scored.sort((a, b) => (like.chieu === 've' ? Number(b.night > 0) - Number(a.night > 0) : 0) || Number(a.x.upcoming > 0) - Number(b.x.upcoming > 0) || b.km - a.km);
    const out: NewDatOption[] = [];
    for (const { x, km, night } of scored.slice(0, 8)) {
      const starts = startTimesFor(like.chieu === 've' && night > 0).filter(okStart);
      if (!starts.length) continue;
      const sug = await this.practice.suggest(u, x.id, 'duong_truong', NEW_DAT_MINUTES, 1, { days: [date], startTimes: starts, limit: 3, perDay: 3 }).catch(() => null);
      for (const g of sug?.suggestions ?? []) {
        if (g.date !== date || !g.vehicleId || !okStart(g.start)) continue;
        const busyUntil = shiftEnd(g.start, g.end, extra); if (!busyUntil) continue;
        if ((await this.pickup.windowErrors(g.teacherId, g.vehicleId, date, g.start, busyUntil)).length) continue;   // khung kéo dài thêm thời gian rước cũng phải trống
        out.push({ studentId: x.id, studentName: x.name, license: x.license, kmLeft: Number.isFinite(km) ? Math.round(km) : -1, nightLeft: night, teacherId: g.teacherId, teacherName: g.teacherName, vehicleId: g.vehicleId, plate: g.plate, date, start: g.start, end: g.end, busyUntil, night: toMinutes(g.start) >= 18 * 60 });
        break;
      }
      if (out.length >= limit) break;
    }
    if (like.chieu === 've') out.sort((a, b) => Number(b.night && b.nightLeft > 0) - Number(a.night && a.nightLeft > 0) || a.start.localeCompare(b.start));
    return out;
  }

  /** Bước d: ngày gần nhất (±7 ngày) có chuyến a/b cho chặng này. */
  async nearbyDays(like: ReqLike, cache: EvalCache = newEvalCache()): Promise<{ date: string; cach: 'a' | 'b' }[]> {
    const out: { date: string; cach: 'a' | 'b' }[] = [], today = nowVN().date;
    for (let k = 1; k <= 7 && out.length < 3; k++) for (const d of [addDays(like.learnDate, -k), addDays(like.learnDate, k)]) {
      if (d <= today) continue;
      const best = (await this.pickup.evaluate({ ...like, id: 0, learnDate: d, veHomSau: false }, { cache })).find((c) => c.ok);
      if (best?.mode) out.push({ date: d, cach: best.mode });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  }

  /** Trang Xếp rước: gợi ý bước c và d cho một chặng chưa có buổi DAT ghép được. */
  async options(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const { req, like } = await this.pickup.reqLike(id);
    if (req.datSessionId) throw new BadRequestException('Chặng này đã được ghép.');
    const cache = newEvalCache(), cands = await this.pickup.evaluate(like, { cache });
    const hasAB = cands.some((c) => c.ok);
    return { request: { id: req.id, code: pickupCode(req.id), chieu: like.chieu, date: like.learnDate, province: like.province }, hasAB, newDat: await this.newDatOptions(u, like), nearby: hasAB ? [] : await this.nearbyDays(like, cache) };
  }

  /** Bước c: xếp buổi DAT mới (điểm đến = tỉnh) cho học viên đang chờ DAT rồi ghép chặng. Lỗi ở bước ghép thì hủy buổi vừa tạo (không báo). */
  async newDat(u: AuthUser, id: number, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const { req, like } = await this.pickup.reqLike(id);
    if (req.datSessionId) throw new BadRequestException('Chặng này đã được ghép.');
    if (metaOf(req.meta).tuLo) throw new BadRequestException('Học viên đã báo tự lo, không cần rước.');
    const studentId = Number(b?.studentId) || 0, teacherId = Number(b?.teacherId) || 0, vehicleId = Number(b?.vehicleId) || 0, date = String(b?.date ?? ''), start = String(b?.start ?? '');
    if (!studentId || !teacherId || !vehicleId || !isDate(date) || !/^\d{2}:\d{2}$/.test(start)) throw new BadRequestException('Thiếu học viên DAT, thầy, xe, ngày hoặc giờ.');
    const end = hm(toMinutes(start) + NEW_DAT_MINUTES), extra = suggestExtra(like.province, false), busyUntil = shiftEnd(start, end, extra);
    if (!busyUntil) throw new BadRequestException('Buổi DAT kèm rước vượt 23:59.');
    const errs = await this.pickup.windowErrors(teacherId, vehicleId, date, start, busyUntil);
    if (errs.length) throw new BadRequestException(errs.join(' '));
    const address = String(b?.address ?? '').trim() || req.address || req.student.address || '';
    if (!address) throw new BadRequestException(`Cần nhập ${like.chieu === 've' ? 'điểm trả' : 'điểm đón'} (địa chỉ) của học viên để báo cho thầy.`);
    const made: any = await this.practice.schedule(u, { studentId, category: 'duong_truong', teacherId, vehicleId, date, start, end, destination: like.province });
    const dsId = made?.session?.id;
    if (!dsId) throw new BadRequestException('Không tạo được buổi DAT.');
    try {
      const out: any = await this.pickup.assign(u, id, { datSessionId: dsId, address });
      return { ...out, message: `${made.message} ${out.message}`, datSessionId: dsId };
    } catch (e) {
      await this.sessions.remove(SYSTEM, dsId, { quiet: true, khongBao: true }).catch(() => undefined);
      throw e;
    }
  }

  /* ===================================================================== cho học viên / n8n ===================================================================== */

  /** Một buổi học (giả định) của học viên tỉnh → có chuyến đi / về ghép được không (a hoặc b). */
  async rideFor(studentId: number, province: string, kind: PickupKind, date: string, learnStart: string | null, learnEnd: string | null, cache: EvalCache = newEvalCache()) {
    const base = { id: 0, studentId, province, kind, learnDate: date, learnStart, learnEnd };
    const di = await this.pickup.evaluate({ ...base, chieu: 'di' }, { cache });
    const ve = kind === 'thi' ? [] : await this.pickup.evaluate({ ...base, chieu: 've' }, { cache });
    // "có xe" với học viên: chuyến cùng ngày học hoặc đón trước tối đa 1 ngày (đón sớm hơn nữa chỉ là phương án nhân viên cân nhắc)
    const near = (c: Candidate) => c.ok && c.daysBefore <= RIDE_NEAR_DAYS;
    const pick = (xs: Candidate[]) => xs.find((c) => near(c) && c.mode === 'a') ?? xs.find((c) => near(c) && c.mode === 'b') ?? null;
    return { di: pick(di), ve: pick(ve) };
  }

  /**
   * Trả kèm khi học viên đặt / đổi buổi sân thô, cảm ứng, thi: `can_ruoc` (học viên tỉnh), `co_chuyen` (đã có chuyến đi ghép được), `co_chuyen_ve`, `loi_nhan`.
   * Không chặn việc đặt buổi. Chặng về không có chuyến và đã gần ngày học → gửi câu hỏi "về hôm sau" ngay.
   */
  async canhBao(studentId: number, s: { kind: PickupKind | null; date: string; start: string | null; end: string | null }): Promise<RuocCanhBao> {
    const none: RuocCanhBao = { can_ruoc: false, co_chuyen: null, co_chuyen_ve: null, loi_nhan: null };
    if (!s.kind) return none;
    const province = await this.provinceOf(studentId);
    if (!province) return none;
    const r = await this.rideFor(studentId, province, s.kind, s.date, s.start, s.end).catch(() => ({ di: null, ve: null }));
    await this.pickup.refresh().then(() => this.pickup.askReturnNextDay(studentId)).catch(() => undefined);
    return { can_ruoc: true, co_chuyen: !!r.di, co_chuyen_ve: s.kind === 'thi' ? null : !!r.ve, loi_nhan: r.di ? null : RUOC_CANH_BAO_TEXT };
  }

  /** Nhãn "Có xe đưa đón" cho các khung giờ (học viên tỉnh): đi và về đều có chuyến a/b. Không phải học viên tỉnh → null. */
  async coXeDuaDon(studentId: number, kind: PickupKind, slots: { date: string; start: string; end: string }[]): Promise<boolean[] | null> {
    const province = await this.provinceOf(studentId);
    if (!province) return null;
    const cache = newEvalCache(), out: boolean[] = [];
    for (const x of slots) { const r = await this.rideFor(studentId, province, kind, x.date, x.start, x.end, cache).catch(() => ({ di: null, ve: null })); out.push(!!r.di && (kind === 'thi' || !!r.ve)); }
    return out;
  }

  /** n8n: ngày, khung giờ có xe đi / về cho học viên tỉnh (tối đa 14 ngày). Không lộ học viên khác. */
  async ngayCoXe(studentId: number, kind: PickupKind, tu: string, den: string) {
    const province = await this.provinceOf(studentId);
    if (!province) return { tinh: '', ngay: [] as any[], ly_do: 'Học viên không thuộc diện rước (không ở tỉnh hoặc hồ sơ ghi "Không rước").' };
    const today = nowVN().date, from = tu > today ? tu : addDays(today, 1), cache = newEvalCache(), days: any[] = [];
    for (let d = from, n = 0; d <= den && n < 14; d = addDays(d, 1), n++) {
      const khung: any[] = [];
      let cDay: NewDatOption[] | null = null;
      for (const b of SAN_THO_BLOCKS) {
        const r = await this.rideFor(studentId, province, kind, d, b.start, b.end, cache).catch(() => ({ di: null, ve: null }));
        let cachDi: 'a' | 'b' | 'c' | null = r.di?.mode ?? null, cachVe: 'a' | 'b' | 'c' | null = kind === 'thi' ? null : r.ve?.mode ?? null;
        if (!cachDi || (!cachVe && kind !== 'thi')) {   // bước c: có thể xếp buổi DAT mới không
          const like: ReqLike = { id: 0, studentId, province, kind, chieu: 'di', learnDate: d, learnStart: b.start, learnEnd: b.end };
          if (!cachDi && (cDay ??= await this.newDatOptions(SYSTEM, like, 1).catch(() => [])).length) cachDi = 'c';
          if (!cachVe && kind !== 'thi' && (await this.newDatOptions(SYSTEM, { ...like, chieu: 've' }, 1).catch(() => [])).length) cachVe = 'c';
        }
        khung.push({ khung: b.key, bat_dau: b.start, ket_thuc: b.end, co_xe_di: !!cachDi, co_xe_ve: kind === 'thi' ? null : !!cachVe, cach_di: cachDi, cach_ve: cachVe });
      }
      days.push({ ngay: d, khung });
    }
    return { tinh: province, ngay: days };
  }
}

@Controller('pickup-route')
@OfficeOnly()
export class PickupRouteController {
  constructor(private s: PickupRouteService) {}
  @Get(':id/options') options(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.options(u, id); }
  @Post(':id/new-dat') newDat(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.newDat(u, id, b); }
}
