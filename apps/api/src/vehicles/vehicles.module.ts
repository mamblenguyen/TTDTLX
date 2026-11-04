import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dateOrNull, reqStr, str } from '../common/util';
import { dbToDate } from '../common/time';

const out = (v: any) => ({ ...v, note: v.data?.ghi_chu ?? '', inspectionExpiry: dbToDate(v.inspectionExpiry), insuranceExpiry: dbToDate(v.insuranceExpiry), permitExpiry: dbToDate(v.permitExpiry) });

@Injectable()
export class VehiclesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  async list() { return (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' } })).map(out); }
  async get(id: number) { const v = await this.prisma.vehicle.findUnique({ where: { id } }); if (!v) throw new NotFoundException('Không tìm thấy xe.'); return out(v); }
  private data(b: any, isNew: boolean) {
    const d: any = {};
    if (isNew || 'plateNumber' in b) d.plateNumber = reqStr(b.plateNumber, 'biển số', 30).toUpperCase();
    for (const k of ['name', 'vehicleType', 'licenseClass']) if (k in b) d[k] = str(b[k], 150);
    for (const [k, l] of [['inspectionExpiry', 'Hạn kiểm định'], ['insuranceExpiry', 'Hạn bảo hiểm'], ['permitExpiry', 'Hạn giấy phép tập lái']] as const) if (k in b) d[k] = dateOrNull(b[k], l);
    if ('note' in b) d.__note = str(b.note, 3000) ?? '';
    return d;
  }
  async create(u: AuthUser, b: any) {
    const d = this.data(b, true);
    if (await this.prisma.vehicle.count({ where: { plateNumber: d.plateNumber } })) throw new BadRequestException('Biển số đã tồn tại.');
    const note = d.__note; delete d.__note; const v = await this.prisma.vehicle.create({ data: { ...d, data: { ghi_chu: note ?? '' } } }); await this.audit.log(u, 'create', 'xe-tap-lai', v.id, v.plateNumber); return out(v);
  }
  async update(u: AuthUser, id: number, b: any) { const d = this.data(b, false); const note = d.__note; delete d.__note; if (note !== undefined) { const cur = await this.prisma.vehicle.findUnique({ where: { id }, select: { data: true } }); d.data = { ...((cur?.data as any) ?? {}), ghi_chu: note }; } const v = await this.prisma.vehicle.update({ where: { id }, data: d }); await this.audit.log(u, 'update', 'xe-tap-lai', id, v.plateNumber); return out(v); }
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
