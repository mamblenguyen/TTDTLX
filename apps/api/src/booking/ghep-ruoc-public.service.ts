/**
 * Link ghép rước xe cho học viên Ở TỈNH (không cần đăng nhập, cùng mã `t` với các link đăng ký khác).
 * Học viên có yêu cầu rước (sinh tự động từ lịch sân thô / cảm ứng / thi) chọn một buổi DAT có sẵn để đi cùng; chọn xong hệ thống ghép luôn
 * (kéo dài buổi DAT, báo học viên và thầy) theo đúng quy tắc người sắp lịch đang dùng (PickupService).
 */
import { metaOf } from '../sessions/pickup.service';
import { publicReasons } from '../common/pickup';
import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { zaloOaUrl } from '../common/zalo-oa-box';
import { SettingsService } from '../common/settings.service';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';
import { CAU_CHUA_DOI_CHIEU, freshGoc } from '../common/sheet-goc';
import { AuthUser } from '../auth/access';
import { jwtSecret } from '../auth/auth.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { checkSanThoToken } from '../common/san-tho-link';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { PICKUP_KIND_LABEL, PickupKind, needsPickup, noPickup } from '../common/pickup';
import { PickupService } from '../sessions/pickup.service';

const SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống (ghép rước qua liên kết)', username: 'ghep-ruoc-link', superAdmin: false, modulePermissions: null };
const dmy = (d: string) => d.split('-').reverse().join('/');

@Injectable()
export class GhepRuocPublicService {
  private hits = new Map<string, number[]>();
  private lastSync = 0;
  constructor(private prisma: PrismaService, private pickup: PickupService, private settings: SettingsService) {}

  private throttle(token: string) {
    const now = Date.now(), list = (this.hits.get(token) ?? []).filter((t) => now - t < 600_000);
    if (list.length >= 240) throw new HttpException('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now); this.hits.set(token, list);
    if (this.hits.size > 2000) for (const k of [...this.hits.keys()].slice(0, 500)) this.hits.delete(k);
  }
  private async student(token: string) {
    const bad = () => new NotFoundException('Liên kết không hợp lệ hoặc đã hết hạn. Bạn nhắn Zalo cho trung tâm để nhận liên kết mới.');
    const r = checkSanThoToken(token, jwtSecret());
    if (!r.ok) throw bad();
    this.throttle(String(token));
    const st = await this.prisma.student.findUnique({ where: { id: r.studentId }, select: { id: true, fullName: true, status: true, province: true, address: true, data: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) throw bad();
    return st;
  }
  /** Đồng bộ yêu cầu rước theo lịch (tối đa một lần mỗi 60 giây cho cả hệ thống). */
  private async syncSoon() { if (Date.now() - this.lastSync < 60_000) return; this.lastSync = Date.now(); await this.pickup.sync(); }

  /** Yêu cầu rước của học viên từ hôm nay trở đi, kèm buổi DAT đã ghép (nếu có). */
  private async requestsOf(studentId: number) {
    await this.syncSoon();
    const rows = (await this.prisma.pickupRequest.findMany({ where: { studentId, chieu: 'di', date: { gte: dateToDb(nowVN().date) } }, include: { datSession: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } } } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] })).filter((r) => !metaOf(r.meta).tuLo);   // chặng đi; học viên đã báo tự đi thì không hiện
    return rows.map((r) => ({
      id: r.id, kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, label: r.label, date: dbToDate(r.date), address: r.address ?? '', extra: r.extraMinutes,
      dat: r.datSession ? { sessionId: r.datSession.id, date: dbToDate(r.datSession.date), start: r.datSession.startTime, end: r.datSession.endTime, teacher: r.datSession.teacher?.fullName ?? '', plate: r.datSession.vehicle?.plateNumber ?? '' } : null,
    }));
  }

  async info(token: string) {
    const st = await this.student(token), name = st.fullName.trim().replace(/\s+/g, ' ');
    const closed = (message: string) => ({ name, state: 'closed' as const, message, address: '', requests: [] as any[] });
    if (noPickup(st.data)) return closed('Hồ sơ của bạn ghi tự đi, không có rước. Nếu cần được rước, vui lòng liên hệ trung tâm.');
    if (!needsPickup(st.province)) return closed('Trang này chỉ dành cho học viên ở tỉnh cần trung tâm rước. Nếu bạn cần được rước, vui lòng liên hệ trung tâm.');
    const requests = await this.requestsOf(st.id);
    if (!requests.length) return closed('Hiện bạn chưa có buổi sân thô, cảm ứng hoặc thi nào cần rước. Khi có lịch, bạn quay lại trang này để chọn buổi DAT đi cùng.');
    return { name, state: 'open' as const, message: '', address: st.address ?? '', province: st.province ?? '', requests, zalo_oa_ve: (st.data as any)?.hoSoThu === true ? null : await zaloOaUrl(this.settings) };
  }

  /** Các buổi DAT có thể đi cùng cho một yêu cầu (chỉ trả buổi ghép được; kèm lý do cho buổi không ghép được để học viên hiểu). */
  async candidates(token: string, requestId: number, extra?: unknown) {
    const st = await this.student(token);
    const req = await this.prisma.pickupRequest.findUnique({ where: { id: requestId }, select: { studentId: true, datSessionId: true } });
    if (!req || req.studentId !== st.id) throw new NotFoundException('Không tìm thấy yêu cầu rước của bạn.');
    if (req.datSessionId) throw new BadRequestException('Yêu cầu này đã được ghép vào một buổi DAT.');
    if (!(await freshGoc(60_000))) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    const r = await this.pickup.candidates(SYSTEM, requestId, extra);
    return {
      request: { id: requestId, label: r.request.label, date: r.request.date, kindLabel: r.request.kindLabel },
      items: r.items.filter((c: any) => c.mode === 'a' && !c.noVehicle && !c.sheetBan).map((c: any) => ({ sessionId: c.sessionId, date: c.date, sameDay: c.sameDay, start: c.start, end: c.end, newEnd: c.newEnd, teacher: c.teacherName, plate: c.plate ?? '', pickupAt: c.pickupAt, arriveAt: c.arriveAt, learnAt: c.learnAt, students: c.students?.length ?? 0, ok: c.ok, reasons: c.ok ? [] : publicReasons(c.reasons)})),
    };
  }

  /** Học viên chọn buổi DAT: ghép ngay (kéo dài buổi, báo học viên và thầy). Cần điểm đón (địa chỉ) — lấy từ hồ sơ hoặc học viên nhập. */
  async choose(token: string, body: any) {
    const st = await this.student(token), requestId = Number(body?.requestId) || 0, datSessionId = Number(body?.datSessionId) || 0;
    const req = requestId ? await this.prisma.pickupRequest.findUnique({ where: { id: requestId }, select: { studentId: true } }) : null;
    if (!req || req.studentId !== st.id) throw new NotFoundException('Không tìm thấy yêu cầu rước của bạn.');
    if (!datSessionId) throw new BadRequestException('Bạn chưa chọn buổi DAT.');
    const address = String(body?.address ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    let out: any;
    try { out = await this.pickup.assign(SYSTEM, requestId, { datSessionId, address }, { onlyA: true }); }
    catch (e: any) { if (e instanceof BadRequestException && !/điểm đón|địa chỉ/.test(String(e.message))) throw new BadRequestException(publicReasons([String(e.message)])[0]); throw e; }   // không lộ lý do nội bộ (tỉnh học viên khác, thiếu xe…)
    return { message: `Đã ghép bạn vào buổi DAT ngày ${dmy(out.datDate)}. Thầy sẽ đón bạn khoảng ${out.pickupAt || 'theo giờ thầy báo'}${out.learnAt && out.datDate === out.date ? `, giờ học ${out.learnAt}` : ''}. Trung tâm đã báo thầy và bạn.`, datDate: out.datDate, pickupAt: out.pickupAt ?? '', newEnd: out.newEnd };
  }

  /** Cho n8n (API 4, cat=ghep_ruoc): tình trạng link ghép rước. */
  async stateForN8n(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, province: true, status: true, data: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    if (INACTIVE_STATUSES.includes(st.status)) return { state: 'closed' as const, message: 'Hồ sơ đang bảo lưu, nghỉ hoặc đã lưu trữ.', da_xep: 0, can: 0 };
    if (noPickup(st.data)) return { state: 'closed' as const, message: 'Hồ sơ ghi học viên tự đi, không có rước.', da_xep: 0, can: 0 };
    if (!needsPickup(st.province)) return { state: 'closed' as const, message: 'Học viên không ở tỉnh nên không có rước xe.', da_xep: 0, can: 0 };
    const rs = await this.requestsOf(studentId), matched = rs.filter((r) => r.dat).length;
    return rs.length ? { state: 'open' as const, message: '', da_xep: matched, can: rs.length } : { state: 'closed' as const, message: 'Chưa có buổi sân thô, cảm ứng hoặc thi nào cần rước.', da_xep: 0, can: 0 };
  }
}

@Controller('ghep-ruoc-public')
export class GhepRuocPublicController {
  constructor(private s: GhepRuocPublicService) {}
  @Public() @Get(':token') info(@Param('token') t: string) { return this.s.info(t); }
  @Public() @Get(':token/:requestId/candidates') candidates(@Param('token') t: string, @Param('requestId', ParseIntPipe) id: number, @Query('extra') extra?: string) { return this.s.candidates(t, id, extra); }
  @Public() @Post(':token/chon') choose(@Param('token') t: string, @Body() b: any) { return this.s.choose(t, b); }
}
