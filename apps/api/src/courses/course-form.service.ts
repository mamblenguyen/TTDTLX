import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isStudent } from '../auth/access';
import { sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { getRows, presetRows, rowsFromForm } from '../common/curriculum';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (c: any): Record<string, any> => (c?.data && typeof c.data === 'object' && !Array.isArray(c.data) ? { ...c.data } : {});
const BENEFITS_KEY = 'dtlx_course_benefit_options';
const DEFAULT_BENEFITS: Record<string, string> = { pickup: 'Có xe đưa rước tận nơi', flexible: 'Học linh động sáng – chiều – tối', guarantee: 'Cam kết học đậu 100%' };
export const COURSE_DOC_KINDS = ['CCCD', 'Giấy khám sức khỏe', 'GPLX', 'Khác'];
export const ENROLL_STATUS = ['Đang tuyển sinh', 'Sắp khai giảng', 'Tạm ngừng', 'Đã kết thúc'];
const nonNeg = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Khóa học (views/noi-dung-website.php + tab Nội dung học của curriculum.php). */
@Injectable()
export class CourseFormService {
  constructor(private prisma: PrismaService, private audit: AuditService, private settings: SettingsService) {}

  private guard(u: AuthUser) { if (isStudent(u) || !canAccess(u, 'noi-dung-website')) throw new ForbiddenException('Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.'); }
  /** Danh mục ưu đãi dạng mảng cặp [id, nhãn] để giữ thứ tự (JSON của MySQL tự xếp lại khoá của đối tượng). */
  private async benefits(): Promise<[string, string][]> { const o = await this.settings.get<[string, string][]>(BENEFITS_KEY); return Array.isArray(o) ? o : Object.entries(DEFAULT_BENEFITS); }

  async list(u: AuthUser) {
    this.guard(u);
    const rows = await this.prisma.course.findMany({ where: { status: { in: ['publish', 'draft'] } }, orderBy: { createdAt: 'desc' } });
    rows.sort((a, b) => (Number(dataOf(a).menu_order) || 0) - (Number(dataOf(b).menu_order) || 0));
    return rows.map((c) => ({ id: c.id, title: c.title, license: c.licenseClass, price: Number(c.salePrice) || Number(c.price), schedule: dataOf(c).schedule ?? '', enroll: dataOf(c).status ?? '', published: c.status === 'publish' }));
  }

  async form(u: AuthUser, id: number) {
    this.guard(u);
    const c = id ? await this.prisma.course.findUnique({ where: { id } }) : null;
    if (id && (!c || !['publish', 'draft'].includes(c.status))) throw new NotFoundException('Không tìm thấy khóa học.');
    const d = dataOf(c), benefits = await this.benefits();
    const selected: string[] = Array.isArray(d.benefit_ids) ? d.benefit_ids : Object.keys(DEFAULT_BENEFITS).filter((k) => d[k] === '1');
    return {
      id, benefits, selected, docKinds: COURSE_DOC_KINDS, enrollStatus: ENROLL_STATUS,
      v: { title: c?.title ?? '', license: c?.licenseClass ?? '', short: d.short ?? '', video_url: d.video_url ?? '', show_video: d.show_video !== '0', price: c ? Number(c.price) || '' : '', sale_price: c?.salePrice ? Number(c.salePrice) : '', duration: d.duration ?? '', schedule: d.schedule ?? '', branch_text: d.branch_text ?? '', badge_text: d.badge_text ?? '', button_text: d.button_text ?? '',
        gio_lt: c ? Number(c.hoursTheory) || '' : '', gio_th: c ? Number(c.hoursPractice) || '' : '', gio_mp: c ? Number(c.hoursSimulation) || '' : '', km_th: c ? Number(c.kmPractice) || '' : '', age: d.age ?? '', usage: d.usage ?? '',
        docs: Array.isArray(c?.documentRequirements) ? (c!.documentRequirements as string[]) : ['CCCD', 'Giấy khám sức khỏe'], enroll: d.status || 'Đang tuyển sinh', post_status: c?.status ?? 'draft', menu_order: Number(d.menu_order) || 0, featured: !!c?.featured,
        show_status: d.show_status === '1', show_meta: d.show_meta === '1', show_price: d.show_price === '1', show_checklist: d.show_checklist === '1' },
    };
  }

  async save(u: AuthUser, id: number | null, b: Record<string, any>) {
    this.guard(u);
    const title = sanitizeText(b.title);
    if (!title) fail('Vui lòng nhập tên khóa học.');
    const old = id ? await this.prisma.course.findUnique({ where: { id } }) : null;
    if (id && !old) fail('Khóa học không hợp lệ.');
    const od = dataOf(old);
    // Danh mục ưu đãi dùng chung: sửa tên/xóa là đổi danh mục của mọi khóa.
    const labels = b.benefit_labels && typeof b.benefit_labels === 'object' && !Array.isArray(b.benefit_labels) ? (b.benefit_labels as Record<string, unknown>) : {};
    const picked = new Set<string>((Array.isArray(b.benefit_selected) ? b.benefit_selected : []).map((x: unknown) => String(x).toLowerCase().replace(/[^a-z0-9_-]/g, '')));
    const options: Record<string, string> = {}, selected: string[] = [];
    for (const [rawId, rawLabel] of Object.entries(labels)) {
      const bid = rawId.toLowerCase().replace(/[^a-z0-9_-]/g, ''), label = sanitizeText(rawLabel);
      if (!bid || !label) continue;
      options[bid] = label; if (picked.has(bid)) selected.push(bid);
    }
    const docs = 'document_policy_submitted' in b ? COURSE_DOC_KINDS.filter((k) => (Array.isArray(b.required_documents) ? b.required_documents : []).includes(k)) : Array.isArray(old?.documentRequirements) ? (old!.documentRequirements as string[]) : ['CCCD', 'Giấy khám sức khỏe'];
    const flag = (k: string) => (b[k] ? '1' : '0');
    // Các trường dành cho website công khai (mô tả thẻ, video, ưu đãi, thứ tự, giá ưu đãi…) chỉ được ghi khi biểu mẫu gửi kèm dấu `website_fields_submitted`.
    // Giao diện hiện tại không còn các ô này nên khi lưu thì giữ nguyên giá trị đã có, không bị xóa.
    const web = 'website_fields_submitted' in b;
    const data = !web ? { ...od, status: sanitizeTextarea(b.status ?? od.status ?? '') } : {
      ...od, ...Object.fromEntries(['short', 'duration', 'schedule', 'status', 'branch_text', 'badge_text', 'button_text', 'age', 'usage'].map((k) => [k, sanitizeTextarea(b[k] ?? '')])),
      show_status: flag('show_status'), show_meta: flag('show_meta'), show_price: flag('show_price'), show_checklist: flag('show_checklist'), show_video: flag('show_video'),
      video_url: /^https?:\/\/\S+$/i.test(String(b.video_url ?? '').trim()) ? String(b.video_url).trim() : '', menu_order: parseInt(String(b.menu_order ?? '0'), 10) || 0, benefit_ids: selected,
      checklist_custom: selected.map((k) => options[k]), ...Object.fromEntries(Object.keys(DEFAULT_BENEFITS).map((k) => [k, selected.includes(k) ? '1' : '0'])),
    };
    const row = { title: title.slice(0, 255), licenseClass: sanitizeTextarea(b.license ?? '').slice(0, 20), price: nonNeg(b.price), salePrice: web ? nonNeg(b.sale_price) || null : old?.salePrice ?? null, hoursTheory: nonNeg(b.gio_lt), hoursPractice: nonNeg(b.gio_th), hoursSimulation: nonNeg(b.gio_mp), kmPractice: nonNeg(b.km_th), status: b.post_status === 'publish' ? 'publish' : 'draft', featured: web ? !!b.featured : !!old?.featured, documentRequirements: docs as any, data: data as any };
    const saved = await this.prisma.$transaction(async (tx) => {
      const c = id ? await tx.course.update({ where: { id }, data: row }) : await tx.course.create({ data: row });
      // đồng bộ nhãn ưu đãi của các khóa khác theo danh mục mới
      if (web) for (const o of await tx.course.findMany({ where: { id: { not: c.id }, status: { in: ['publish', 'draft', 'private'] } } })) {
        const od2 = dataOf(o); if (!Array.isArray(od2.benefit_ids)) continue;
        const keep = od2.benefit_ids.filter((k: string) => k in options);
        await tx.course.update({ where: { id: o.id }, data: { data: { ...od2, benefit_ids: keep, checklist_custom: keep.map((k: string) => options[k]) } } });
      }
      return c;
    });
    if (web) await this.settings.set(u, BENEFITS_KEY, Object.entries(options));
    await this.audit.log(u, id ? 'update' : 'create', 'noi-dung-website', saved.id, title);
    return { id: saved.id, message: 'Đã lưu khóa học.' };
  }

  async remove(u: AuthUser, id: number) {
    this.guard(u);
    const c = await this.prisma.course.findUnique({ where: { id } });
    if (!c) fail('Khóa học không hợp lệ.');
    await this.prisma.course.update({ where: { id }, data: { status: 'trash' } });
    await this.audit.log(u, 'delete', 'noi-dung-website', id, c!.title);
    return { message: 'Đã chuyển khóa học vào thùng rác.' };
  }

  async curriculum(u: AuthUser, id: number) {
    this.guard(u);
    const c = await this.prisma.course.findUnique({ where: { id } });
    if (!c || !['publish', 'draft'].includes(c.status)) throw new NotFoundException('Không tìm thấy khóa học.');
    return { id, title: c.title, license: c.licenseClass, rows: getRows(c.curriculum) };
  }

  async saveCurriculum(u: AuthUser, id: number, b: Record<string, any>) {
    this.guard(u);
    const c = await this.prisma.course.findUnique({ where: { id } });
    if (!c || !['publish', 'draft'].includes(c.status)) fail('Phiên làm việc hết hạn hoặc khóa học không hợp lệ.');
    const rows = b.load_preset ? presetRows(c!.licenseClass, c!.title) : rowsFromForm(b.nd);
    const before = getRows(c!.curriculum);
    await this.prisma.course.update({ where: { id }, data: { curriculum: rows as any } });
    await this.audit.log(u, 'config', 'noi-dung-website', id, 'Nội dung học', { before, after: rows });
    return { count: rows.length, message: (b.load_preset ? 'Đã nạp mẫu theo hạng: ' : 'Đã lưu nội dung học: ') + rows.length + ' mục.' };
  }
}

@Controller('course-form')
@StaffOnly()
export class CourseFormController {
  constructor(private s: CourseFormService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get('new') formNew(@CurrentUser() u: AuthUser) { return this.s.form(u, 0); }
  @Get(':id') form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.form(u, id); }
  @Get(':id/curriculum') curriculum(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.curriculum(u, id); }
  @Post('save') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, null, b); }
  @Post(':id/save') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.save(u, id, b); }
  @Post(':id/curriculum') saveCurriculum(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.saveCurriculum(u, id, b); }
  @Post(':id/delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
