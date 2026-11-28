import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { money, reqStr, str } from '../common/util';
import { LICENSE_CLASSES } from '../common/constants';
import { Prisma } from '@prisma/client';
import { cleanDocRequirements } from '../common/documents';

const LOAI = ['ly_thuyet', 'ly_thuyet_online', 'san_tho', 'sa_hinh', 'duong_truong', 'ban_dem', 'xe_tu_dong', 'xe_tai', 'cam_ung', 'cam_ung_duong_truong', 'thi_thu', 'thi', 'khac'];
const DON_VI = ['buoi', 'gio', 'km', 'ngay'];
/** Chuẩn hóa 1 dòng nội dung học (tên, loại, số lượng, đơn vị…). */
export function cleanCurriculumRow(r: any, i: number) {
  const ten = str(r?.ten, 150); if (!ten) return null;
  const so = Math.max(0, Number(r.so_luong) || 0), max = Math.max(0, Number(r.toi_da) || 0);
  return { id: str(r.id, 40) ?? `nd_${i}_${Date.now().toString(36)}`, ten, loai: LOAI.includes(r.loai) ? r.loai : 'khac', so_luong: so, toi_da: max > so ? max : 0, don_vi: DON_VI.includes(r.don_vi) ? r.don_vi : 'buoi', gio_kem: Math.max(0, Number(r.gio_kem) || 0), ap_dung_tu: (Array.isArray(r.ap_dung_tu) ? r.ap_dung_tu : []).filter((h: string) => LICENSE_CLASSES.includes(h)), bat_buoc: !!r.bat_buoc, ghi_chu: str(r.ghi_chu, 300) ?? '' };
}

const NUM = ['price', 'salePrice', 'hoursTheory', 'hoursPractice', 'hoursSimulation', 'kmPractice'] as const;
/** Decimal của Prisma serialize thành chuỗi – trả về số cho giao diện. */
const out = (c: any) => ({ ...c, ...Object.fromEntries(NUM.map((k) => [k, c[k] === null || c[k] === undefined ? null : Number(c[k])])) });

@Injectable()
export class CoursesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  async list() { return (await this.prisma.course.findMany({ orderBy: { id: 'desc' }, include: { _count: { select: { classes: true, students: true } } } })).map(out); }
  async get(id: number) { const c = await this.prisma.course.findUnique({ where: { id }, include: { _count: { select: { classes: true, students: true } } } }); if (!c) throw new NotFoundException('Không tìm thấy khóa học.'); return out(c); }
  private data(b: any, isNew: boolean) {
    const d: any = {};
    if (isNew || 'title' in b) d.title = reqStr(b.title, 'tên khóa học');
    if (isNew || 'licenseClass' in b) { d.licenseClass = reqStr(b.licenseClass, 'hạng'); if (!LICENSE_CLASSES.includes(d.licenseClass)) throw new BadRequestException('Hạng không hợp lệ.'); }
    for (const [k, l] of [['price', 'Học phí'], ['salePrice', 'Giá khuyến mãi'], ['hoursTheory', 'Giờ lý thuyết'], ['hoursPractice', 'Giờ thực hành'], ['hoursSimulation', 'Giờ mô phỏng'], ['kmPractice', 'Km thực hành']] as const) if (k in b) d[k] = b[k] === null || b[k] === '' ? (k === 'salePrice' ? null : 0) : money(b[k], l);
    if ('status' in b) { d.status = str(b.status, 20) ?? 'publish'; if (!['publish', 'draft'].includes(d.status)) throw new BadRequestException('Trạng thái khóa học không hợp lệ.'); }
    if (d.salePrice !== undefined && d.salePrice !== null && (d.price ?? b.price) !== undefined && Number(d.salePrice) > Number(d.price ?? b.price)) throw new BadRequestException('Giá khuyến mãi không được cao hơn học phí.');
    if ('featured' in b) d.featured = !!b.featured;
    if ('curriculum' in b) d.curriculum = (Array.isArray(b.curriculum) ? b.curriculum : []).map(cleanCurriculumRow).filter(Boolean);
    // null = dùng giấy tờ mặc định; mảng (kể cả rỗng) = cấu hình riêng của khóa.
    if ('documentRequirements' in b) d.documentRequirements = b.documentRequirements === null ? Prisma.DbNull : cleanDocRequirements(b.documentRequirements);
    return d;
  }
  async create(u: AuthUser, b: any) { const c = await this.prisma.course.create({ data: this.data(b, true) }); await this.audit.log(u, 'create', 'noi-dung-website', c.id, c.title); return this.get(c.id); }
  async update(u: AuthUser, id: number, b: any) {
    const before = await this.get(id);
    const d = this.data(b, false);
    if (d.salePrice !== undefined && d.salePrice !== null && Number(d.salePrice) > Number(d.price ?? before.price)) throw new BadRequestException('Giá khuyến mãi không được cao hơn học phí.');
    const c = await this.prisma.course.update({ where: { id }, data: d });
    await this.audit.log(u, 'update', 'noi-dung-website', id, c.title, 'curriculum' in d ? { curriculumBefore: before.curriculum } : undefined);
    return this.get(id);
  }
  async remove(u: AuthUser, id: number) { if (await this.prisma.class.count({ where: { courseId: id } })) throw new BadRequestException('Khóa còn lớp, không thể xóa.'); if (await this.prisma.student.count({ where: { courseId: id } })) throw new BadRequestException('Khóa còn học viên, không thể xóa.'); await this.prisma.course.delete({ where: { id } }); await this.audit.log(u, 'delete', 'noi-dung-website', id); return { ok: true }; }
}

@Controller('courses') @StaffOnly()
export class CoursesController {
  constructor(private s: CoursesService) {}
  @Get() list() { return this.s.list(); }
  @Get(':id') get(@Param('id', ParseIntPipe) id: number) { return this.s.get(id); }
  @Post() @Access('noi-dung-website') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Patch(':id') @Access('noi-dung-website') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Delete(':id') @Access('noi-dung-website') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
@Module({ controllers: [CoursesController], providers: [CoursesService], exports: [CoursesService] })
export class CoursesModule {}
