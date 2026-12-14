import { BadRequestException, CanActivate, Body, ConflictException, Controller, ExecutionContext, Get, HttpException, HttpStatus, Injectable, NotFoundException, Post, Query, Res, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { TheoryService } from '../sessions/theory.service';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { N8nHookService } from './n8n-hook.service';
import { firstInstallmentPaid, hvIdOf, onlineLicenseOk, parseHvId, phoneTail } from '../common/n8n-api';
import { INACTIVE_STATUSES } from '../common/constants';
import { paidAmount } from '../common/student-rules';
import { theoryLicenseOk } from '../common/theory';

const SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'n8n (Zalo)', username: 'n8n', superAdmin: false, modulePermissions: null };
const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => new HttpException({ message, code, ...extra }, status);
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? s.data : {});

/** Mọi API n8n gọi vào: khóa x-schedule-key đã nhập ở CMS + giới hạn 300 lần/phút. */
@Injectable()
export class N8nKeyGuard implements CanActivate {
  private hits: number[] = [];
  constructor(private hook: N8nHookService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (!(await this.hook.verifyKey(req.headers?.['x-schedule-key']))) throw err(401, 'sai_khoa', 'Sai hoặc thiếu khóa x-schedule-key.');
    const now = Date.now(); this.hits = this.hits.filter((t) => now - t < 60_000);
    if (this.hits.length >= 300) throw err(HttpStatus.TOO_MANY_REQUESTS, 'qua_nhanh', 'Gọi quá nhanh, vui lòng thử lại sau ít giây.');
    this.hits.push(now);
    return true;
  }
}

@Injectable()
export class N8nApiService {
  constructor(private prisma: PrismaService, private theory: TheoryService, private sanTho: SanThoPublicService) {}

  /** Tìm học viên theo hv_id (ưu tiên) hoặc số điện thoại. */
  async student(hvId: unknown, sdt: unknown) {
    const id = parseHvId(hvId);
    if (String(hvId ?? '').trim() && !id) throw err(400, 'du_lieu_sai', 'hv_id không hợp lệ.');
    if (id) {
      const st = await this.prisma.student.findUnique({ where: { id } });
      if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
      return st;
    }
    const tail = phoneTail(sdt);
    if (!tail) throw err(400, 'du_lieu_sai', 'Cần hv_id hoặc sdt hợp lệ.');
    const found = await this.prisma.student.findMany({ where: { phone: { contains: tail.slice(-3) } } });
    const hit = found.filter((s) => phoneTail(s.phone) === tail);
    const active = hit.filter((s) => !INACTIVE_STATUSES.includes(s.status));
    const pick = active.length ? active : hit;
    if (!pick.length) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (pick.length > 1) throw err(409, 'nhieu_hoc_vien', 'Có nhiều học viên dùng số điện thoại này, hãy gửi hv_id.');
    return pick[0];
  }

  /** Chống xử lý trùng: cùng request_id thì trả đúng kết quả lần đầu. */
  async once<T>(requestId: unknown, endpoint: string, run: () => Promise<T>): Promise<{ status: number; body: any }> {
    const rid = String(requestId ?? '').trim();
    if (!/^[\w.:-]{6,100}$/.test(rid)) throw err(400, 'thieu_request_id', 'Cần request_id (6–100 ký tự chữ, số, - _ . :).');
    try { await this.prisma.n8nRequest.create({ data: { requestId: rid, endpoint } }); }
    catch {
      const old = await this.prisma.n8nRequest.findUnique({ where: { requestId: rid } });
      if (old && old.endpoint === endpoint && old.status > 0) return { status: old.status, body: old.response };
      throw err(409, 'dang_xu_ly', 'Yêu cầu này đang được xử lý hoặc request_id đã dùng cho việc khác.');
    }
    try {
      const body = await run();
      await this.prisma.n8nRequest.update({ where: { requestId: rid }, data: { status: 201, response: body as any } });
      return { status: 201, body };
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() < 500) {
        const r: any = e.getResponse();
        const body = { message: r?.message ?? e.message, ...(typeof r?.code === 'string' ? { code: r.code } : {}), ...(Array.isArray(r?.cac_buoi) ? { cac_buoi: r.cac_buoi } : {}) };
        await this.prisma.n8nRequest.update({ where: { requestId: rid }, data: { status: e.getStatus(), response: body as any } });
        return { status: e.getStatus(), body };
      }
      await this.prisma.n8nRequest.delete({ where: { requestId: rid } }).catch(() => undefined); // lỗi hệ thống: cho phép gọi lại
      throw e;
    }
  }

  private shape(plan: any) {
    const cac = (plan.sessions as any[]).map((s, i) => ({ stt: i + 1, ngay: s.date, bat_dau: s.start, ket_thuc: s.end }));
    const first = (plan.sessions as any[])[0];
    return { cac_buoi: cac, link_hoc: plan.mode === 'online' ? String(first?.joinUrl || plan.modes?.online?.joinUrl || '') : '', dia_chi: plan.mode === 'offline' ? String(first?.place || plan.modes?.offline?.place || '') : '' };
  }

  /** API 3: đăng ký học lý thuyết, xếp ngay đủ số buổi, không báo học viên. */
  async enrollTheory(body: any) {
    const hinh = String(body?.hinh_thuc ?? '');
    if (hinh !== 'online' && hinh !== 'truc_tiep') throw err(400, 'du_lieu_sai', 'hinh_thuc chỉ nhận online hoặc truc_tiep.');
    const mode = hinh === 'online' ? ('online' as const) : ('offline' as const);
    const st = await this.student(body?.hv_id, body?.sdt);
    const cfg = await this.theory.config();
    if (!cfg.enabled) throw err(409, 'chua_du_dieu_kien', 'Trung tâm chưa mở lịch học lý thuyết cố định.');
    if (INACTIVE_STATUSES.includes(st.status)) throw err(409, 'chua_du_dieu_kien', 'Hồ sơ đang bảo lưu, nghỉ hoặc đã lưu trữ nên chưa đăng ký lý thuyết được.');
    if (!theoryLicenseOk(cfg, st.licenseClass)) throw err(409, 'khong_hoc_ly_thuyet', `Hạng ${st.licenseClass || '(chưa chọn)'} không học lý thuyết theo lịch cố định.`);
    const th = dataOf(st).theory as { mode?: string } | undefined;
    if (th?.mode) {
      const cur = await this.theory.planOf(st.id);
      throw err(409, 'da_dang_ky', `Học viên đã đăng ký học lý thuyết ${th.mode === 'online' ? 'online' : 'trực tiếp'}.`, { cac_buoi: this.shape(cur).cac_buoi });
    }
    if (mode === 'online' && !onlineLicenseOk(st.licenseClass, st.currentLicense)) throw err(409, 'khong_ho_tro_online', 'Hạng này chỉ học lý thuyết trực tiếp, không học online.');
    const a = await this.prisma.payment.aggregate({ where: { studentId: st.id }, _sum: { amount: true }, _count: { _all: true } });
    const paid = paidAmount(dataOf(st).openingPaid, Number(a._sum.amount ?? 0), a._count._all, dataOf(st).paidLegacy);
    if (!firstInstallmentPaid(Number(st.tuitionTotal), paid, Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [])) throw err(409, 'chua_du_dieu_kien', 'Học viên chưa đóng học phí lần 1 nên chưa đăng ký lý thuyết được.');
    try { await this.theory.enroll(SYSTEM, st.id, mode, { notify: false }); }
    catch (e) { if (e instanceof BadRequestException) throw err(409, 'khong_xep_duoc', String((e.getResponse() as any)?.message ?? e.message)); throw e; }
    const plan = await this.theory.planOf(st.id);
    return { hinh_thuc: hinh, ...this.shape(plan) };
  }

  /** API 4: link đăng ký thực hành. */
  async practiceLink(q: any) {
    const cat = String(q?.cat ?? 'san_tho');
    if (cat !== 'san_tho') throw err(400, 'cat_chua_ho_tro', 'Hiện mới có trang đăng ký cho cat=san_tho.');
    const st = await this.student(q?.hv_id, q?.sdt);
    return { hv_id: hvIdOf(st.id), ...(await this.sanTho.linkForN8n(st.id)) };
  }
}

@Controller('n8n')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nApiController {
  constructor(private s: N8nApiService) {}
  @Post('ly-thuyet/dang-ky') async enroll(@Body() b: any, @Body('request_id') rid: string, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(rid, 'ly-thuyet', () => this.s.enrollTheory(b));
    res.status(r.status);
    return r.body;
  }
  @Get('link-thuc-hanh') link(@Query() q: any) { return this.s.practiceLink(q); }
}
