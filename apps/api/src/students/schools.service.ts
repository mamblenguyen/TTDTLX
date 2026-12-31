/** Trường đào tạo (Cài đặt → Trường đào tạo): thêm / sửa / xóa trường và link học online 120 giờ (treo giờ) của từng trường. */
import { BadRequestException, Body, Controller, Get, Injectable, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { Access, AdminOnly, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { khoaOf } from '../common/khoa-info';
import { School, SCHOOLS_KEY, cleanLink, normalizeSchools, schoolErrors, upsertSchool } from '../common/schools';

@Injectable()
export class SchoolsService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  async all(): Promise<School[]> { return normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)); }

  /** Số học viên (chưa lưu trữ) đang chọn từng trường. */
  private async usage(ids: number[]): Promise<Map<number, number>> {
    const m = new Map<number, number>();
    for (const id of ids) m.set(id, await this.prisma.student.count({ where: { status: { not: 'Lưu trữ' }, data: { path: '$.truong_id', equals: id } } }));
    return m;
  }

  /** Tên các khóa (lớp) đang chọn từng trường. */
  private async khoaDung(): Promise<Map<number, string[]>> {
    const m = new Map<number, string[]>();
    for (const c of await this.prisma.class.findMany({ select: { name: true, data: true }, orderBy: { id: 'desc' } })) { const t = khoaOf(c.data).truongId; if (t) m.set(t, [...(m.get(t) ?? []), c.name]); }
    return m;
  }

  async list() {
    const items = await this.all(), [used, khoa] = await Promise.all([this.usage(items.map((s) => s.id)), this.khoaDung()]);
    return { items: items.map((s) => ({ ...s, students: used.get(s.id) ?? 0, khoa: khoa.get(s.id) ?? [] })) };
  }

  async save(u: AuthUser, b: Record<string, unknown>) {
    const list = await this.all();
    const input = { id: Math.max(0, Math.trunc(Number(b.id)) || 0), name: String(b.ten ?? '').replace(/\s+/g, ' ').trim().slice(0, 100), link: cleanLink(b.link), note: String(b.ghi_chu ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) };
    const errs = schoolErrors(input, list);
    if (errs.length) throw new BadRequestException(errs.join(' '));
    const before = list.find((s) => s.id === input.id) ?? null, { list: next, saved } = upsertSchool(list, input);
    await this.settings.set(u, SCHOOLS_KEY, next);
    await this.audit.log(u, input.id ? 'update' : 'create', 'truong-dao-tao', saved.id, saved.name, { before, after: saved });
    return { message: input.id ? `Đã lưu trường ${saved.name}.` : `Đã thêm trường ${saved.name}.`, item: saved };
  }

  /** Chỉ xóa được trường chưa có học viên nào chọn (kể cả học viên đang bảo lưu / nghỉ) và chưa có khóa nào chọn. */
  async remove(u: AuthUser, b: Record<string, unknown>) {
    const id = Math.trunc(Number(b.id)) || 0, list = await this.all(), s = list.find((x) => x.id === id);
    if (!s) throw new BadRequestException('Không tìm thấy trường cần xóa.');
    const n = await this.prisma.student.count({ where: { status: { not: 'Lưu trữ' }, data: { path: '$.truong_id', equals: id } } });
    if (n) throw new BadRequestException(`Không xóa được: còn ${n} học viên đang chọn trường ${s.name}. Hãy đổi trường cho các học viên này trước.`);
    const kd = (await this.khoaDung()).get(id) ?? [];
    if (kd.length) throw new BadRequestException(`Không xóa được: khóa ${kd.slice(0, 5).join(', ')}${kd.length > 5 ? ` và ${kd.length - 5} khóa khác` : ''} đang chọn trường ${s.name}. Hãy đổi trường của khóa ở trang Lớp học trước.`);
    await this.settings.set(u, SCHOOLS_KEY, list.filter((x) => x.id !== id));
    await this.audit.log(u, 'delete', 'truong-dao-tao', id, s.name, { before: s });
    return { message: `Đã xóa trường ${s.name}.` };
  }
}

@Controller('schools')
@StaffOnly()
export class SchoolsController {
  constructor(private s: SchoolsService) {}
  /** Mọi nhân viên xem được (để chọn trường trong hồ sơ học viên). */
  @Get() list() { return this.s.list(); }
  @Post('save') @AdminOnly() @Access('cai-dat') save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b ?? {}); }
  @Post('delete') @AdminOnly() @Access('cai-dat') remove(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.remove(u, b ?? {}); }
}
