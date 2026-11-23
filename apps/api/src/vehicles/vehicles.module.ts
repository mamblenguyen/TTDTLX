import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dateOrNull, reqStr, str } from '../common/util';
import { dbToDate } from '../common/time';
import { BranchService } from '../common/branch.service';

const out = (v: any) => ({ ...v, note: v.data?.ghi_chu ?? '', trainingOff: v.data?.training_off === true, inspectionExpiry: dbToDate(v.inspectionExpiry), insuranceExpiry: dbToDate(v.insuranceExpiry), permitExpiry: dbToDate(v.permitExpiry) });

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
  async remove(u: AuthUser, id: number) { if (await this.prisma.session.count({ where: { vehicleId: id } })) throw new BadRequestException('Xe đã có lịch sử buổi học, không thể xóa.'); await this.prisma.vehicle.delete({ where: { id } }); await this.audit.log(u, 'delete', 'xe-tap-lai', id); return { ok: true }; }
}
@Controller('vehicles') @StaffOnly()
export class VehiclesController {
  constructor(private s: VehiclesService) {}
  @Get() list() { return this.s.list(); }
  @Get(':id') get(@Param('id', ParseIntPipe) id: number) { return this.s.get(id); }
  @Post() @Access('xe-tap-lai') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Patch(':id') @Access('xe-tap-lai') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Delete(':id') @Access('xe-tap-lai') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
@Module({ controllers: [VehiclesController], providers: [VehiclesService], exports: [VehiclesService] })
export class VehiclesModule {}
