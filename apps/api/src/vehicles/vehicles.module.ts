import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dateOrNull, reqStr, str } from '../common/util';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { OffRange, offHit, offRangesOf } from '../common/rules';
import { BranchService } from '../common/branch.service';

const out = (v: any) => ({ ...v, note: v.data?.ghi_chu ?? '', trainingOff: v.data?.training_off === true, offCount: offRangesOf(v.data?.off_ranges).filter((r) => r.to >= nowVN().date).length, inspectionExpiry: dbToDate(v.inspectionExpiry), insuranceExpiry: dbToDate(v.insuranceExpiry), permitExpiry: dbToDate(v.permitExpiry) });

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService, private audit: AuditService, private branches: BranchService) {}
  async list() {
    const names = new Map((await this.branches.all()).map((b) => [b.id, b.name])), def = await this.branches.defaultId();
    return (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' } })).map((v) => ({ ...out(v), branchId: v.branchId || def, branch: names.get(v.branchId || def) ?? '' }));
  }
  async get(id: number) { const v = await this.prisma.vehicle.findUnique({ where: { id } }); if (!v) throw new NotFoundException('Không tìm thấy xe.'); return out(v); }
  private data(b: any, isNew: boolean) {
    const d: any = {};
    if (isNew || 'plateNumber' in b) d.plateNumber = reqStr(b.plateNumber, 'biển số', 30).toUpperCase();
    for (const k of ['name', 'vehicleType', 'licenseClass']) if (k in b) d[k] = str(b[k], 150);
    for (const [k, l] of [['inspectionExpiry', 'Hạn kiểm định'], ['insuranceExpiry', 'Hạn bảo hiểm'], ['permitExpiry', 'Hạn giấy phép tập lái']] as const) if (k in b) d[k] = dateOrNull(b[k], l);
    if ('note' in b) d.__note = str(b.note, 3000) ?? '';
    if ('trainingOff' in b) d.__off = b.trainingOff === true || ['1', 'true', 'on'].includes(String(b.trainingOff));
    if (b.branchId !== undefined && b.branchId !== '') d.__branch = b.branchId;
    return d;
  }
  async create(u: AuthUser, b: any) {
    const d = this.data(b, true); d.branchId = await this.branches.pick(d.__branch, 0); delete d.__branch;
    if (await this.prisma.vehicle.count({ where: { plateNumber: d.plateNumber } })) throw new BadRequestException('Biển số đã tồn tại.');
    const note = d.__note, off = d.__off; delete d.__note; delete d.__off; const v = await this.prisma.vehicle.create({ data: { ...d, data: { ghi_chu: note ?? '', ...(off ? { training_off: true } : {}) } } }); await this.audit.log(u, 'create', 'xe-tap-lai', v.id, v.plateNumber); return out(v);
  }
  async update(u: AuthUser, id: number, b: any) { const d = this.data(b, false); if (d.__branch !== undefined) { const cur = await this.prisma.vehicle.findUnique({ where: { id }, select: { branchId: true } }); d.branchId = await this.branches.pick(d.__branch, cur?.branchId ?? 0); } delete d.__branch; const note = d.__note, off = d.__off; delete d.__note; delete d.__off; if (note !== undefined || off !== undefined) { const cur = await this.prisma.vehicle.findUnique({ where: { id }, select: { data: true } }); const nd: any = { ...((cur?.data as any) ?? {}) }; if (note !== undefined) nd.ghi_chu = note; if (off !== undefined) { if (off) nd.training_off = true; else delete nd.training_off; } d.data = nd; } const v = await this.prisma.vehicle.update({ where: { id }, data: d }); await this.audit.log(u, 'update', 'xe-tap-lai', id, v.plateNumber); return out(v); }
  /** Lịch tắt xe theo ngày/buổi + các buổi ĐÃ xếp xe này rơi vào lịch tắt (hệ thống không tự dời, người sắp lịch cần đổi xe). */
  private async affected(id: number, ranges: OffRange[]) {
    if (!ranges.length) return [];
    const rows = await this.prisma.session.findMany({ where: { vehicleId: id, date: { gte: dateToDb(nowVN().date) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { teacher: { select: { fullName: true } }, participants: { select: { studentId: true, kind: true } } } });
    return rows.filter((x) => offHit({ offRanges: ranges }, dbToDate(x.date), x.startTime, x.endTime)).map((x) => ({ id: x.id, date: dbToDate(x.date), start: x.startTime, end: x.endTime, teacher: x.teacher?.fullName ?? '', category: x.category ?? '', students: new Set([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)]).size }));
  }
  async offGet(id: number) {
    const v = await this.prisma.vehicle.findUnique({ where: { id }, select: { plateNumber: true, data: true } }); if (!v) throw new NotFoundException('Không tìm thấy xe.');
    const ranges = offRangesOf((v.data as any)?.off_ranges); return { plate: v.plateNumber, today: nowVN().date, ranges, affected: await this.affected(id, ranges) };
  }
  async offSave(u: AuthUser, id: number, b: any) {
    const v = await this.prisma.vehicle.findUnique({ where: { id } }); if (!v) throw new NotFoundException('Không tìm thấy xe.');
    const raw = Array.isArray(b?.ranges) ? b.ranges : null; if (!raw) throw new BadRequestException('Thiếu danh sách lịch tắt.');
    if (raw.length > 100) throw new BadRequestException('Tối đa 100 dòng lịch tắt cho mỗi xe.');
    const ranges = raw.map((r: any, i: number): OffRange => {
      const from = String(r?.from ?? ''), to = String(r?.to ?? r?.from ?? ''), part = String(r?.part ?? 'all');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new BadRequestException(`Dòng ${i + 1}: ngày không hợp lệ.`);
      if (from > to) throw new BadRequestException(`Dòng ${i + 1}: ngày bắt đầu phải trước hoặc bằng ngày kết thúc.`);
      if (!['all', 'sang', 'chieu', 'toi'].includes(part)) throw new BadRequestException(`Dòng ${i + 1}: buổi không hợp lệ.`);
      return { from, to, part: part as OffRange['part'], reason: String(r?.reason ?? '').trim().slice(0, 200) };
    }).sort((x: OffRange, y: OffRange) => x.from.localeCompare(y.from));
    const data = { ...((v.data as object) ?? {}), off_ranges: ranges };
    await this.prisma.vehicle.update({ where: { id }, data: { data: data as any } });
    await this.audit.log(u, 'update', 'xe-tap-lai', id, `Lịch tắt xe ${v.plateNumber}: ${ranges.length} dòng`).catch(() => undefined);
    return { plate: v.plateNumber, today: nowVN().date, ranges, affected: await this.affected(id, ranges) };
  }
  async remove(u: AuthUser, id: number) { if (await this.prisma.session.count({ where: { vehicleId: id } })) throw new BadRequestException('Xe đã có lịch sử buổi học, không thể xóa.'); await this.prisma.vehicle.delete({ where: { id } }); await this.audit.log(u, 'delete', 'xe-tap-lai', id); return { ok: true }; }
}
@Controller('vehicles') @StaffOnly()
export class VehiclesController {
  constructor(private s: VehiclesService) {}
  @Get() list() { return this.s.list(); }
  @Get(':id/off') off(@Param('id', ParseIntPipe) id: number) { return this.s.offGet(id); }
  @Patch(':id/off') @Access('xe-tap-lai') offSave(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.offSave(u, id, b); }
  @Get(':id') get(@Param('id', ParseIntPipe) id: number) { return this.s.get(id); }
  @Post() @Access('xe-tap-lai') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Patch(':id') @Access('xe-tap-lai') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Delete(':id') @Access('xe-tap-lai') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
@Module({ controllers: [VehiclesController], providers: [VehiclesService], exports: [VehiclesService] })
export class VehiclesModule {}
