import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, OnModuleInit, Post, Query, Req } from '@nestjs/common';
import { PrismaService, BRANCH_MODELS } from '../prisma/prisma.service';
import { AuditService } from './audit.service';
import { AuthUser, isAdmin, isStudent } from '../auth/access';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { BranchScope, getRequestContext, withoutBranchFilter } from './request-context';
import { defaultBranchId, resolveBranchScope } from './branch-scope';
import { dateToDb, dbToDate, isDate } from './time';
import { sanitizeText, isEmail, normalizePhone } from './fee-schedule';

const fail = (m: string): never => { throw new BadRequestException(m); };
export const BRANCH_COOKIE = 'dtlx_branch';
const STATUS = ['hoat_dong', 'ngung'];
const lc = (m: string) => m.charAt(0).toLowerCase() + m.slice(1);

/** Mã chi nhánh: in hoa, không dấu, chỉ chữ/số/gạch. */
export const normalizeCode = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'D').toUpperCase().replace(/[^A-Z0-9_-]/g, '');

@Injectable()
export class BranchService implements OnModuleInit {
  private cache: { at: number; rows: any[] } | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async onModuleInit() { await this.ensureDefault().catch(() => undefined); }

  /** Chưa có chi nhánh nào: tự tạo "Cần Thơ" (mã CT) với địa chỉ/SĐT/email lấy từ cài đặt nếu có. Dữ liệu cũ (branch_id = 0) tự thuộc chi nhánh này, không cần gán lại. */
  async ensureDefault() {
    if ((await this.prisma.branch.count()) > 0) return;
    await this.prisma.branch.create({ data: { code: 'CT', name: 'Cần Thơ' } }).catch(() => undefined);
    this.cache = null;
  }

  async all(): Promise<any[]> {
    if (this.cache && Date.now() - this.cache.at < 10_000) return this.cache.rows;
    const rows = await withoutBranchFilter(() => this.prisma.branch.findMany({ orderBy: { id: 'asc' } }));
    this.cache = { at: Date.now(), rows };
    return rows;
  }
  invalidate() { this.cache = null; }
  async defaultId() { return defaultBranchId(await this.all()); }

  /** Tính phạm vi chi nhánh của request (lỗi → không lọc: fail-open). */
  async scopeFor(u: AuthUser, cookie: unknown): Promise<BranchScope> {
    try {
      const branches = await this.all();
      const selected = String(cookie ?? '').split(/[,_]/).map((x) => parseInt(x, 10)).filter((x) => x > 0);
      return resolveBranchScope({ branches, role: u.role, superAdmin: u.superAdmin, userBranchIds: u.branchIds ?? null, selected });
    } catch { return { ids: null, current: 0, allowed: null }; }
  }

  /** Chi nhánh gán cho bản ghi từ ô chọn trong form: phải tồn tại, còn hoạt động (trừ khi là chi nhánh hiện có của bản ghi) và nằm trong phạm vi của người dùng. Rỗng → chi nhánh đang chọn. */
  async pick(raw: unknown, existing = 0): Promise<number> {
    const scope = getRequestContext()?.branch;
    const branches = await this.all();
    if (!branches.length) return 0;
    const want = parseInt(String(raw ?? ''), 10) || 0;
    if (!want) return existing || scope?.current || defaultBranchId(branches);
    const b = branches.find((x) => x.id === want);
    if (!b) return fail('Chi nhánh không hợp lệ.');
    if (b.status !== 'hoat_dong' && want !== existing && !(existing === 0 && want === defaultBranchId(branches))) fail('Chi nhánh đã ngừng hoạt động, không chọn được cho bản ghi mới.');
    if (scope?.allowed && !scope.allowed.includes(want)) fail('Bạn không có quyền làm việc tại chi nhánh này.');
    return want;
  }

  /** Danh sách chi nhánh chọn được trong form + chi nhánh mặc định cho bản ghi mới. */
  async options(u: AuthUser) {
    const scope = getRequestContext()?.branch ?? { ids: null, current: 0, allowed: null };
    const branches = await this.all();
    const usable = branches.filter((b) => b.status === 'hoat_dong' && (!scope.allowed || scope.allowed.includes(b.id)));
    return { branches: usable.map((b) => ({ id: b.id, code: b.code, name: b.name })), current: scope.current, multi: usable.length >= 2, defaultId: defaultBranchId(branches) };
  }

  /** Thanh lọc trên menu: chỉ hiện khi người dùng có từ 2 chi nhánh trở lên. */
  async filterState(u: AuthUser, cookie: unknown) {
    if (isStudent(u)) return { show: false, branches: [], selected: [] };
    const branches = await this.all();
    const scope = await this.scopeFor(u, cookie);
    const allowed = branches.filter((b) => !scope.allowed || scope.allowed.includes(b.id));
    const selected = String(cookie ?? '').split(/[,_]/).map((x) => parseInt(x, 10)).filter((x) => allowed.some((b) => b.id === x));
    return { show: allowed.length >= 2 && u.role !== 'giao_vien', branches: allowed.map((b) => ({ id: b.id, name: b.name })), selected };
  }

  private requireSuper(u: AuthUser) { if (!(isAdmin(u) && u.superAdmin)) throw new ForbiddenException('Chỉ Quản trị viên cấp cao được quản lý chi nhánh.'); }

  async list(u: AuthUser) {
    this.requireSuper(u);
    const branches = await this.all(), def = defaultBranchId(branches);
    const managers = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return {
      defaultId: def, warnings: await this.warnings(branches),
      rows: branches.map((b) => ({ id: b.id, code: b.code, name: b.name, address: b.address ?? '', phone: b.phone ?? '', email: b.email ?? '', managerId: b.managerId ?? 0, manager: managers.get(b.managerId ?? -1) ?? '', foundedDate: dbToDate(b.foundedDate), licenseNo: b.licenseNo ?? '', taxCode: b.taxCode ?? '', note: b.note ?? '', status: b.status, isDefault: b.id === def })),
      staff: [...managers.entries()].map(([id, name]) => ({ id, name })),
    };
  }

  async warnings(branches: any[]) {
    const w: string[] = [];
    if (!branches.length) w.push('Chưa khởi tạo chi nhánh mặc định. Hãy thêm chi nhánh đầu tiên.');
    const err = PrismaService.branchFilterError;
    if (err) w.push('Bộ lọc chi nhánh đang TẮT do lỗi: ' + err);
    return w;
  }

  async get(u: AuthUser, id: number) {
    this.requireSuper(u);
    const b = (await this.all()).find((x) => x.id === id);
    if (!b) throw new NotFoundException('Không tìm thấy chi nhánh.');
    return b;
  }

  async save(u: AuthUser, b: Record<string, any>) {
    this.requireSuper(u);
    const id = parseInt(String(b.id ?? '0'), 10) || 0;
    const name = sanitizeText(b.ten).slice(0, 190), code = normalizeCode(b.ma).slice(0, 30);
    if (!name) fail('Vui lòng nhập tên chi nhánh.');
    if (!code) fail('Vui lòng nhập mã chi nhánh (chữ và số, không dấu).');
    const email = sanitizeText(b.email); if (email && !isEmail(email)) fail('Email không hợp lệ.');
    const phone = normalizePhone(b.sdt); if (phone === null) fail('Số điện thoại không hợp lệ.');
    const founded = String(b.ngay_thanh_lap ?? ''); if (founded && !isDate(founded)) fail('Ngày thành lập không hợp lệ.');
    const manager = parseInt(String(b.nguoi_phu_trach ?? '0'), 10) || 0;
    if (manager && !(await this.prisma.staff.count({ where: { id: manager } }))) fail('Người phụ trách không hợp lệ.');
    const status = String(b.trang_thai ?? 'hoat_dong'); if (!STATUS.includes(status)) fail('Trạng thái không hợp lệ.');
    const rows = await this.all(), def = defaultBranchId(rows);
    if (rows.some((r) => r.id !== id && r.code === code)) fail('Mã chi nhánh đã tồn tại.');
    if (rows.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) fail('Tên chi nhánh đã tồn tại.');
    if (id && !rows.some((r) => r.id === id)) throw new NotFoundException('Không tìm thấy chi nhánh.');
    if (id && id === def && status === 'ngung') fail('Chi nhánh mặc định không được ngừng hoạt động.');
    const data = { code, name, address: sanitizeText(b.dia_chi).slice(0, 500) || null, phone: phone || null, email: email || null, managerId: manager || null, foundedDate: founded ? dateToDb(founded) : null, licenseNo: sanitizeText(b.so_giay_phep_dao_tao).slice(0, 100) || null, taxCode: sanitizeText(b.mst).slice(0, 50) || null, note: String(b.ghi_chu ?? '').replace(/<[^>]*>/g, '').trim() || null, status };
    const saved = id ? await this.prisma.branch.update({ where: { id }, data }) : await this.prisma.branch.create({ data });
    this.invalidate();
    await this.audit.log(u, id ? 'update' : 'create', 'chi-nhanh', saved.id, name);
    return { id: saved.id, message: id ? 'Đã cập nhật chi nhánh.' : 'Đã thêm chi nhánh.' };
  }

  async toggle(u: AuthUser, id: number) {
    this.requireSuper(u);
    const rows = await this.all(), b = rows.find((x) => x.id === id);
    if (!b) throw new NotFoundException('Không tìm thấy chi nhánh.');
    if (id === defaultBranchId(rows)) fail('Chi nhánh mặc định không được ngừng hoạt động.');
    const status = b.status === 'hoat_dong' ? 'ngung' : 'hoat_dong';
    await this.prisma.branch.update({ where: { id }, data: { status } });
    this.invalidate();
    await this.audit.log(u, 'update', 'chi-nhanh', id, status === 'ngung' ? 'Ngừng chi nhánh' : 'Mở lại chi nhánh');
    return { message: status === 'ngung' ? 'Đã ngừng chi nhánh.' : 'Đã mở lại chi nhánh.' };
  }

  /** Số bản ghi đang thuộc chi nhánh (chi nhánh mặc định: tính cả bản ghi chưa gán = 0). */
  async usage(id: number): Promise<{ total: number; staff: number }> {
    const def = await this.defaultId(), ids = id === def ? [id, 0] : [id];
    return withoutBranchFilter(async () => {
      let total = 0;
      for (const m of BRANCH_MODELS) total += await (this.prisma as any)[lc(m)].count({ where: { branchId: { in: ids } } });
      const staff = (await this.prisma.staff.findMany({ select: { branchIds: true } })).filter((s) => Array.isArray(s.branchIds) && (s.branchIds as any[]).map(Number).includes(id)).length;
      return { total, staff };
    });
  }

  async remove(u: AuthUser, id: number) {
    this.requireSuper(u);
    const rows = await this.all(), b = rows.find((x) => x.id === id);
    if (!b) throw new NotFoundException('Không tìm thấy chi nhánh.');
    if (id === defaultBranchId(rows)) fail('Chi nhánh mặc định không được xóa.');
    const use = await this.usage(id);
    if (use.total > 0 || use.staff > 0) fail(`Chi nhánh đã có dữ liệu (${use.total} bản ghi, ${use.staff} nhân viên) nên không xóa được. Hãy chuyển dữ liệu sang chi nhánh khác hoặc chọn Ngừng.`);
    await this.prisma.branch.delete({ where: { id } });
    this.invalidate();
    await this.audit.log(u, 'delete', 'chi-nhanh', id, b.name);
    return { message: 'Đã xóa chi nhánh.' };
  }
}

@Controller('branches')
@StaffOnly()
export class BranchController {
  constructor(private s: BranchService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get('options') options(@CurrentUser() u: AuthUser) { return this.s.options(u); }
  @Get('filter') filter(@CurrentUser() u: AuthUser, @Req() req: any) { return this.s.filterState(u, req.cookies?.[BRANCH_COOKIE]); }
  @Get('one') one(@CurrentUser() u: AuthUser, @Query('id') id: string) { return this.s.get(u, parseInt(id, 10) || 0); }
  @Post('save') save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b ?? {}); }
  @Post('toggle') toggle(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.toggle(u, parseInt(String(b?.id), 10) || 0); }
  @Post('delete') remove(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.remove(u, parseInt(String(b?.id), 10) || 0); }
}
