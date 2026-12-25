import { BadRequestException, Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { TEST_ENV_KEY, TestEnv, normalizeTestEnv, testAllowsStudent, testIds } from './test-env';
import { parseHvIds } from './notify-schedule';

@Injectable()
export class TestEnvService {
  constructor(private settings: SettingsService, private audit: AuditService) {}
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
    await this.settings.set(u, TEST_ENV_KEY, env);
    await this.audit.log(u, 'config', 'cai-dat-lich-gui', 0, (env.enabled ? `Bật môi trường thử (hồ sơ: ${env.hoSo})` : 'Tắt môi trường thử') + (env.moDat ? ` · Mở DAT để thử: ${env.moDat}` : '')).catch(() => undefined);
    return env;
  }
}

@Controller('test-env')
export class TestEnvController {
  constructor(private s: TestEnvService) {}
  /** Cho mọi nhân sự đã đăng nhập: có đang ở môi trường thử không (để hiện dải cảnh báo). */
  @Get('status') @StaffOnly() async status() { const e = await this.s.get(); return { enabled: e.enabled, hoSo: e.hoSo }; }
  @Get() @StaffOnly() @Access('cai-dat') get() { return this.s.get(); }
  @Put() @StaffOnly() @Access('cai-dat') put(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b); }
}
