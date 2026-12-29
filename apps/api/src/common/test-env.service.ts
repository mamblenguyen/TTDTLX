import { BadRequestException, Body, Controller, Get, Injectable, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LOAI_BAT_DEFAULT, normalizeN8nRules } from './n8n-jobs';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { TEST_ENV_KEY, TestEnv, normalizeTestEnv, testAllowsStudent, testIds } from './test-env';
import { parseHvIds } from './notify-schedule';

@Injectable()
export class TestEnvService {
  constructor(private settings: SettingsService, private audit: AuditService, private prisma: PrismaService) {}
  async get(): Promise<TestEnv> { return normalizeTestEnv(await this.settings.get(TEST_ENV_KEY, null)); }
  /** true = học viên này KHÔNG được nhận tin ra ngoài lúc này (môi trường thử đang bật và hồ sơ không nằm trong danh sách). */
  async blocks(studentId: number): Promise<boolean> { return !testAllowsStudent(await this.get(), studentId); }
  async save(u: AuthUser, body: any): Promise<TestEnv> {
    const raw = body?.hoSo;
    if (raw !== undefined && String(raw ?? '').trim() && !parseHvIds(raw).length) throw new BadRequestException('Danh sách hồ sơ thử không có mã hợp lệ (chỉ gồm chữ và số, cách nhau dấu phẩy).');
    const hoSoMoi = parseHvIds(body?.hoSo ?? (await this.get()).hoSo), lack = parseHvIds(body?.moDat).filter((x) => !hoSoMoi.includes(x));
    if (lack.length) throw new BadRequestException(`Mở DAT để thử chỉ nhận hồ sơ có trong danh sách hồ sơ thử. Chưa có: ${lack.join(', ')}.`);
    const env = normalizeTestEnv({ ...(await this.get()), ...body });
    if (env.enabled && !testIds(env).length) throw new BadRequestException('Cần có ít nhất một hồ sơ thử (mã hv_id) khi bật môi trường thử, nếu không sẽ chặn tin của mọi học viên.');
    const prev = await this.get();
    await this.settings.set(u, TEST_ENV_KEY, env);
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, (env.enabled ? `Bật môi trường thử (hồ sơ: ${env.hoSo})` : 'Tắt môi trường thử') + (env.moDat ? ` · Mở DAT để thử: ${env.moDat}` : '')).catch(() => undefined);
    // Chuyển sang chạy thật (tắt môi trường thử) hoặc thêm hồ sơ vào danh sách thử: việc tạo từ trước đó không gửi dồn cho học viên
    const added = testIds(env).some((x) => !testIds(prev).includes(x));
    if ((prev.enabled && !env.enabled) || (env.enabled && added)) await this.boQuaViecTruoc(u, Date.now(), 'Bỏ qua (tạo khi đang thử)').catch(() => undefined);
    return env;
  }

  /**
   * Bỏ qua mọi việc báo Zalo tạo TRƯỚC thời điểm `atMs`: việc đang chờ ở "Báo khách qua Zalo" (không có hoạt động sau mốc), việc đang chờ / đã vào API 1 của tin gửi ngay (xác nhận lịch, hồ sơ mới, khai giảng, ghép rước),
   * và đặt mốc "bật từ" của mọi loại tin để tin tạo trước mốc không gửi bù. Việc tạo SAU mốc không bị ảnh hưởng.
   */
  async boQuaViecTruoc(u: AuthUser, atMs: number, lyDo: string) {
    const at = new Date(atMs), note = lyDo.slice(0, 190);
    const tasks = await this.prisma.zaloTask.updateMany({ where: { status: 'pending', updatedAt: { lt: at } }, data: { status: 'skipped', doneBy: u?.entityId ?? 0, doneAt: new Date(), note } });
    const rows = await this.prisma.xacNhanLich.updateMany({ where: { status: { in: ['cho', 'api1'] }, createdAt: { lt: at } }, data: { status: 'xong', nextAt: null, lastError: note.slice(0, 190) } });
    const cur = normalizeN8nRules(await this.settings.get('n8n_rules', null)), batTu: Record<string, string> = { ...cur.batTu };
    for (const k of Object.keys(LOAI_BAT_DEFAULT)) if (!batTu[k] || Date.parse(batTu[k]) < atMs) batTu[k] = at.toISOString();
    await this.settings.set(u, 'n8n_rules', { ...cur, batTu });
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, `${lyDo}: ${tasks.count} việc báo Zalo, ${rows.count} việc gửi ngay (tạo trước ${at.toISOString()})`).catch(() => undefined);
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
  @Put() @StaffOnly() @Access('cai-dat') put(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b); }
}
