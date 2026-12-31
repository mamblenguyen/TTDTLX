import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LOAI_BAT_DEFAULT, normalizeN8nRules } from './n8n-jobs';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { TEST_ENV_KEY, TestEnv, normalizeTestEnv, testAllowsStudent, testIds } from './test-env';
import { parseHvIds } from './notify-schedule';
import { duocGuiZalo } from './pham-vi-gui';

@Injectable()
export class TestEnvService {
  constructor(private settings: SettingsService, private audit: AuditService, private prisma: PrismaService) {}
  async get(): Promise<TestEnv> { return normalizeTestEnv(await this.settings.get(TEST_ENV_KEY, null)); }
  /** true = học viên này KHÔNG được nhận tin ra ngoài lúc này (môi trường thử đang bật và hồ sơ không nằm trong danh sách). */
  async blocks(studentId: number): Promise<boolean> { return !testAllowsStudent(await this.get(), studentId); }
  /**
   * Trong các học viên này, ai được nhận việc / tin Zalo tự động (xem pham-vi-gui.ts). `xemTruoc`: tính như khi môi trường thử đã tắt.
   */
  async duocGui(ids: number[], xemTruoc = false): Promise<Set<number>> {
    const list = [...new Set(ids)].filter((x) => x > 0); if (!list.length) return new Set();
    const e = await this.get(), env = xemTruoc ? { ...e, enabled: false } : e, tu = normalizeN8nRules(await this.settings.get('n8n_rules', null)).chiGuiTuNgay;
    return new Set((await this.prisma.student.findMany({ where: { id: { in: list } }, select: { id: true, licenseClass: true, createdAt: true, data: true } })).filter((s) => duocGuiZalo(s, env, tu)).map((s) => s.id));
  }
  async duocGuiMot(id: number): Promise<boolean> { return (await this.duocGui([id])).has(id); }
  /** Kiểm tra dữ liệu gửi lên; trả cấu hình đang lưu và cấu hình sẽ lưu. */
  private async doc(body: any): Promise<{ prev: TestEnv; env: TestEnv }> {
    const raw = body?.hoSo, prev = await this.get();
    if (raw !== undefined && String(raw ?? '').trim() && !parseHvIds(raw).length) throw new BadRequestException('Danh sách hồ sơ thử không có mã hợp lệ (chỉ gồm chữ và số, cách nhau dấu phẩy).');
    const hoSoMoi = parseHvIds(body?.hoSo ?? prev.hoSo), lack = parseHvIds(body?.moDat).filter((x) => !hoSoMoi.includes(x));
    if (lack.length) throw new BadRequestException(`Mở DAT để thử chỉ nhận hồ sơ có trong danh sách hồ sơ thử. Chưa có: ${lack.join(', ')}.`);
    const env = normalizeTestEnv({ ...prev, ...body });
    if (env.enabled && !testIds(env).length) throw new BadRequestException('Cần có ít nhất một hồ sơ thử (mã hv_id) khi bật môi trường thử, nếu không sẽ chặn tin của mọi học viên.');
    return { prev, env };
  }
  /**
   * Lưu thay đổi này sẽ bỏ qua việc của ai: `tat` = tắt môi trường thử (mọi học viên), `them` = chỉ các mã vừa thêm, `khong` = không bỏ qua gì.
   */
  private phamVi(prev: TestEnv, env: TestEnv): { kieu: 'tat' | 'them' | 'khong'; ma: string[] } {
    if (!prev.enabled) return { kieu: 'khong', ma: [] };
    if (!env.enabled) return { kieu: 'tat', ma: [] };
    const ma = testIds(env).filter((x) => !testIds(prev).includes(x));
    return ma.length ? { kieu: 'them', ma } : { kieu: 'khong', ma: [] };
  }
  /** Đếm trước khi lưu: số việc đang chờ sẽ bị bỏ qua (không ghi gì). */
  async demBoQua(body: any): Promise<{ kieu: 'tat' | 'them' | 'khong'; so_viec: number; ma: string[] }> {
    const { prev, env } = await this.doc(body), p = this.phamVi(prev, env);
    if (p.kieu === 'khong') return { ...p, so_viec: 0 };
    const w = this.dieuKien(new Date(), p.kieu === 'them' ? p.ma.map((x) => parseInt(x, 36)) : undefined);
    const [a, b] = await Promise.all([this.prisma.zaloTask.count({ where: w.task }), this.prisma.xacNhanLich.count({ where: w.row })]);
    return { ...p, so_viec: a + b };
  }
  async save(u: AuthUser, body: any): Promise<TestEnv> {
    const { prev, env } = await this.doc(body), p = this.phamVi(prev, env);
    // Bỏ qua việc tạo từ trước TRƯỚC KHI lưu (lỗi thì không lưu), để không có lúc nào n8n lấy được việc cũ. Tắt môi trường thử: việc của mọi học viên; thêm mã: chỉ việc của các mã vừa thêm.
    if (p.kieu !== 'khong') await this.boQuaViecTruoc(u, Date.now(), 'Bỏ qua (tạo khi đang thử)', p.kieu === 'them' ? p.ma.map((x) => parseInt(x, 36)) : undefined);
    await this.settings.set(u, TEST_ENV_KEY, env);
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, (env.enabled ? `Bật môi trường thử (hồ sơ: ${env.hoSo})` : 'Tắt môi trường thử') + (env.moDat ? ` · Mở DAT để thử: ${env.moDat}` : '')).catch(() => undefined);
    return env;
  }

  private dieuKien(at: Date, studentIds?: number[]) {
    const who = studentIds ? { studentId: { in: studentIds } } : {};
    return { task: { status: 'pending', updatedAt: { lt: at }, ...who }, row: { status: { in: ['cho', 'api1'] }, createdAt: { lt: at }, ...who } };
  }

  /**
   * Bỏ qua mọi việc báo Zalo tạo TRƯỚC thời điểm `atMs`: việc đang chờ ở "Báo khách qua Zalo" (không có hoạt động sau mốc), việc đang chờ / đã vào API 1 của tin gửi ngay (xác nhận lịch, hồ sơ mới, khai giảng, ghép rước),
   * và đặt mốc "bật từ" của mọi loại tin để tin tạo trước mốc không gửi bù. Việc tạo SAU mốc không bị ảnh hưởng.
   * `studentIds`: chỉ các học viên này, và KHÔNG đổi mốc "bật từ" (mốc chung cho mọi học viên).
   */
  async boQuaViecTruoc(u: AuthUser, atMs: number, lyDo: string, studentIds?: number[]) {
    const at = new Date(atMs), note = lyDo.slice(0, 190), w = this.dieuKien(at, studentIds);
    const tasks = await this.prisma.zaloTask.updateMany({ where: w.task, data: { status: 'skipped', doneBy: u?.entityId ?? 0, doneAt: new Date(), note } });
    const rows = await this.prisma.xacNhanLich.updateMany({ where: w.row, data: { status: 'xong', nextAt: null, lastError: note.slice(0, 190) } });
    if (!studentIds) {
      const cur = normalizeN8nRules(await this.settings.get('n8n_rules', null)), batTu: Record<string, string> = { ...cur.batTu };
      for (const k of Object.keys(LOAI_BAT_DEFAULT)) if (!batTu[k] || Date.parse(batTu[k]) < atMs) batTu[k] = at.toISOString();
      await this.settings.set(u, 'n8n_rules', { ...cur, batTu });
    }
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, `${lyDo}${studentIds ? ` (chỉ hồ sơ ${studentIds.map((x) => x.toString(36)).join(', ')})` : ''}: ${tasks.count} việc báo Zalo, ${rows.count} việc gửi ngay (tạo trước ${at.toISOString()})`).catch(() => undefined);
    return { tasks: tasks.count, guiNgay: rows.count, truoc: at.toISOString() };
  }
}

@Controller('test-env')
export class TestEnvController {
  constructor(private s: TestEnvService) {}
  /** Cho mọi nhân sự đã đăng nhập: có đang ở môi trường thử không (để hiện dải cảnh báo). */
  @Get('status') @StaffOnly() async status() { const e = await this.s.get(); return { enabled: e.enabled, hoSo: e.hoSo }; }
  @Get() @StaffOnly() @Access('cai-dat') get() { return this.s.get(); }
  /** Nút "Bỏ qua tất cả việc tạo trước ngày…" (trang Báo khách qua Zalo). `truoc` = YYYY-MM-DD (đầu ngày giờ Việt Nam); trống = ngay bây giờ. */
  @Post('bo-qua-truoc') @StaffOnly() @Access('cai-dat') async boQuaTruoc(@CurrentUser() u: AuthUser, @Body() b: any) {
    const d = String(b?.truoc ?? '').trim(); let at = Date.now();
    if (d) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + 'T00:00:00Z'))) throw new BadRequestException('Ngày không hợp lệ (dạng yyyy-mm-dd).'); at = Date.parse(d + 'T00:00:00+07:00'); }
    const r = await this.s.boQuaViecTruoc(u, at, d ? `Bỏ qua việc tạo trước ngày ${d}` : 'Bỏ qua việc tạo trước thời điểm này');
    return { ok: true, ...r, message: `Đã bỏ qua ${r.tasks} việc báo Zalo và ${r.guiNgay} việc gửi ngay tạo trước mốc.` };
  }
  /** Số việc sẽ bị bỏ qua nếu lưu cấu hình này (để hỏi lại trước khi lưu). */
  @Post('dem-bo-qua') @HttpCode(200) @StaffOnly() @Access('cai-dat') demBoQua(@Body() b: any) { return this.s.demBoQua(b); }
  @Put() @StaffOnly() @Access('cai-dat') put(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b); }
}
