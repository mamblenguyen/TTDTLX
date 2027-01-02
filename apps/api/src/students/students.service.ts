import { LinkKhoaService } from '../common/link-khoa.service';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BranchService } from '../common/branch.service';
import { ZaloContactService } from '../common/zalo-contact.service';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { AuthUser, canAccess, feeEditor, isAdmin, isOffice, isScheduler } from '../auth/access';
import { dateOrNull, intOrNull, money, page, str, reqStr } from '../common/util';
import { dbToDate, nowVN } from '../common/time';
import { INACTIVE_STATUSES, LICENSE_CLASSES, STUDENT_STATUSES } from '../common/constants';
import { hashPassword } from '../auth/auth.service';
import { paidAmount, studentChanges, studentFingerprint } from '../common/student-rules';
import { withNamedLock } from '../common/lock';
import { emitHoSoMoi } from '../common/hook-bus';
import { ruocCfg } from '../common/diem-den';
import { docTinhNoiO } from '../common/noi-o';
import { capNhatDiemDen } from '../sessions/diem-den.service';

const APPROVAL = ['Đã duyệt hồ sơ', 'Đang học'];

/** Hồ sơ đủ điều kiện duyệt: CCCD, ngày sinh, liên hệ, địa chỉ, hạng đăng ký (+ lớp khi chuyển sang đang học). */
export function approvalMissing(s: { cccd?: string | null; dob?: Date | null; phone?: string | null; email?: string | null; address?: string | null; licenseClass?: string | null; classId?: number | null }, status: string): string[] {
  const m: string[] = [];
  if (!s.cccd) m.push('CCCD'); if (!s.dob) m.push('ngày sinh'); if (!s.phone && !s.email) m.push('số điện thoại hoặc email');
  if (!s.address) m.push('địa chỉ'); if (!s.licenseClass) m.push('hạng đăng ký');
  if (status === 'Đang học' && !s.classId) m.push('lớp');
  return m;
}

@Injectable()
export class StudentsService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private progress: ProgressService, private branches: BranchService, private zalo: ZaloContactService, private linkKhoa: LinkKhoaService) {}

  private async where(u: AuthUser, q: any) {
    const and: any[] = [];
    let status = String(q.status ?? '');
    if (status && status !== 'tat-ca' && !STUDENT_STATUSES.includes(status)) status = '';
    if (!status) and.push({ status: { not: 'Lưu trữ' } }); else if (status !== 'tat-ca') and.push({ status });
    if (q.classId === 'none') and.push({ classId: null }); else if (q.classId) and.push({ classId: Number(q.classId) });
    const hangs = String(q.license ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);   // chọn nhiều hạng: B,C,D
    if (hangs.length) and.push({ licenseClass: { in: hangs } });
    if (q.owner === 'me' && isOffice(u)) and.push({ ownerId: u.entityId });
    if (q.zalo && isOffice(u)) { const w = await this.zalo.whereTheo(String(q.zalo)); if (w) and.push(w); }   // quan tâm Zalo OA: quan_tam | bo | chua
    if (q.truong === 'chua' && isOffice(u)) and.push({ id: { in: [0, ...(await this.linkKhoa.chuaTruong({ tuDong: true })).map((x) => x.id)] } });   // chưa biết trường nên chưa gửi được link học online
    if (q.q) { const t = String(q.q).trim(); and.push({ OR: [{ fullName: { contains: t } }, { profileCode: { contains: t } }, { phone: { contains: t } }, { cccd: { contains: t } }] }); }
    const vis = await this.scope.visibleClassIds(u);
    if (vis !== null) { const taught = await this.scope.taughtStudentIds(u); and.push({ OR: [{ classId: { in: vis.length ? vis : [0] } }, ...(taught.length ? [{ id: { in: taught } }] : [])] }); }
    return { AND: and };
  }

  /** Bộ lọc danh sách (dùng chung cho các màn hình thống kê của quản lý). */
  whereFor(u: AuthUser, q: any) { return this.where(u, q); }

  async list(u: AuthUser, q: any, only?: number[]) {
    const where = await this.where(u, q); const { skip, take, page: pg, limit } = page(q);
    if (only) where.AND.push({ id: { in: only.length ? only : [0] } });
    const [total, rows] = await Promise.all([this.prisma.student.count({ where }), this.prisma.student.findMany({ where, orderBy: { id: 'desc' }, skip, take, include: { class: { select: { id: true, name: true } }, owner: { select: { id: true, fullName: true } } } })]);
    const bnames = new Map((await this.branches.all()).map((b) => [b.id, b.name])), defBranch = await this.branches.defaultId();
    const showFees = !isScheduler(u);
    const paid = showFees && rows.length ? await this.prisma.payment.groupBy({ by: ['studentId'], where: { studentId: { in: rows.map((r) => r.id) } }, _sum: { amount: true }, _count: { _all: true } }) : [];
    const paidMap = new Map(paid.map((p) => [p.studentId, { sum: Number(p._sum.amount ?? 0), n: p._count._all }]));
    const paidOf = (s: any) => { const m = paidMap.get(s.id) ?? { sum: 0, n: 0 }; return paidAmount((s.data as any)?.openingPaid, m.sum, m.n, (s.data as any)?.paidLegacy); };
    const oa = isOffice(u) ? await this.zalo.trangThai(rows.map((r) => r.id)) : null;
    const thieu = new Set(oa && rows.length ? (await this.linkKhoa.chuaTruong({ ids: rows.map((r) => r.id), tuDong: true })).map((x) => x.id) : []);
    return { total, page: pg, limit, items: rows.map((s) => ({ ...(thieu.has(s.id) ? { thieuTruong: true } : {}), ...(oa ? { zaloOa: oa.get(s.id) } : {}), branch: bnames.get(s.branchId || defBranch) ?? '', note: s.note ?? '', createdAt: s.createdAt.toISOString(), id: s.id, fullName: s.fullName, profileCode: s.profileCode, licenseClass: s.licenseClass, phone: s.phone, status: s.status, class: s.class, owner: s.owner ? { id: s.owner.id, name: s.owner.fullName } : null, ...(showFees ? { tuitionTotal: Number(s.tuitionTotal), paid: paidOf(s) } : {}) })) };
  }

  async get(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id }, include: { class: true, course: { select: { id: true, title: true } }, owner: { select: { id: true, fullName: true } } } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    // Học viên chỉ xem hồ sơ của chính mình (không xem bạn cùng lớp); nhân viên theo phạm vi lớp.
    if (u.role === 'hoc_vien' ? u.entityId !== id : !(await this.scope.canSeeStudent(u, s))) throw new ForbiddenException('Học viên ngoài phạm vi quản lý.');
    const { tuitionTotal, feeSchedule, extraFees, ...rest } = s;
    const base: any = { ...rest, tinh_noi_o: s.homeProvince ?? null, dob: dbToDate(s.dob), intakeDate: dbToDate(s.intakeDate), cccdIssuedAt: dbToDate(s.cccdIssuedAt), classJoinedAt: dbToDate(s.classJoinedAt) };
    if (!isScheduler(u)) {
      const paid = await this.prisma.payment.aggregate({ where: { studentId: id }, _sum: { amount: true }, _count: { _all: true } });
      Object.assign(base, { tuitionTotal: Number(tuitionTotal), feeSchedule, extraFees, paid: paidAmount((s.data as any)?.openingPaid, Number(paid._sum.amount ?? 0), paid._count._all, (s.data as any)?.paidLegacy) });
    }
    base.progress = await this.progress.forStudent(id);
    base.safeDrivingYears = (s.data as any)?.safeDrivingYears ?? null;
    base.enrollments = Array.isArray((s.data as any)?.enrollments) ? (s.data as any).enrollments : [];
    base.hasSnapshot = !!s.curriculumSnapshot;
    base.revision = this.revisionOf(s);
    base.events = Array.isArray((s.data as any)?.events) ? (s.data as any).events : [];
    return base;
  }

  private async build(u: AuthUser, body: any, before: any | null) {
    const d: any = {};
    const id = before?.id ?? 0;
    d.fullName = reqStr(body.fullName ?? before?.fullName, 'họ tên');
    for (const k of ['phone', 'email', 'address', 'gender', 'cccd', 'cccdIssuedPlace', 'emergencyName', 'emergencyPhone', 'currentLicense']) if (k in body) d[k] = str(body[k], k === 'address' ? 500 : 190);
    const tinh = 'tinh_noi_o' in body ? docTinhNoiO(body.tinh_noi_o, await ruocCfg(this.prisma), before?.homeProvince) : '';
    if (tinh === null || (!before && !tinh)) throw new BadRequestException('Chọn tỉnh nơi ở của học viên');
    if (tinh) d.homeProvince = tinh;
    if (d.cccd && !/^\d{9,12}$/.test(d.cccd)) throw new BadRequestException('CCCD phải gồm 9–12 chữ số.');
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) throw new BadRequestException('Email không hợp lệ.');
    for (const [k, label] of [['dob', 'Ngày sinh'], ['cccdIssuedAt', 'Ngày cấp CCCD'], ['intakeDate', 'Ngày tiếp nhận']] as const) if (k in body) d[k] = dateOrNull(body[k], label);
    const today = nowVN().date; if (d.dob && dbToDate(d.dob) >= today) throw new BadRequestException('Ngày sinh không hợp lệ.');
    if ('licenseClass' in body) { d.licenseClass = str(body.licenseClass, 20); if (d.licenseClass && !LICENSE_CLASSES.includes(d.licenseClass)) throw new BadRequestException('Hạng đăng ký không hợp lệ.'); }
    if ('courseId' in body) d.courseId = intOrNull(body.courseId);
    if ('safeDrivingYears' in body) {
      const y = body.safeDrivingYears === null || body.safeDrivingYears === '' ? null : Number(body.safeDrivingYears);
      if (y !== null && (!Number.isFinite(y) || y < 0 || y > 80)) throw new BadRequestException('Thời gian lái xe an toàn không hợp lệ (số năm từ 0 đến 80).');
      const cur = before?.data && typeof before.data === 'object' && !Array.isArray(before.data) ? { ...(before.data as any) } : {};
      d.data = { ...cur, safeDrivingYears: y };
    }
    // lớp
    if ('classId' in body) {
      const classId = intOrNull(body.classId);
      if (classId !== (before?.classId ?? null)) {
        if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được ghi danh hoặc chuyển lớp.');
        if (classId) {
          const c = await this.prisma.class.findUnique({ where: { id: classId } });
          if (!c) throw new BadRequestException('Lớp không hợp lệ.');
          if (!(await this.scope.canSeeClass(u, classId))) throw new BadRequestException('Lớp ngoài phạm vi quản lý.');
          const lic = d.licenseClass ?? before?.licenseClass;
          if (!lic || lic !== c.licenseClass) throw new BadRequestException('Hạng đăng ký không khớp hạng đào tạo của lớp.');
          if (c.status !== 'Đang mở') throw new BadRequestException('Không thể xếp mới vào lớp đã kết thúc.');
          if (c.capacity > 0 && (await this.prisma.student.count({ where: { classId, id: { not: id || undefined }, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } })) >= c.capacity) throw new BadRequestException('Lớp đã đủ sĩ số.');
          d.classJoinedAt = dateOrNull(today);
        }
        if (id) {
          const future = await this.prisma.session.count({ where: { date: { gte: dateOrNull(today)! }, OR: [{ studentId: id }, { participants: { some: { studentId: id } } }] } });
          if (future) throw new BadRequestException(`Học viên còn ${future} buổi học sắp tới. Hãy hủy hoặc chuyển các buổi đó trước khi đổi lớp.`);
        }
        d.classId = classId;
      }
    }
    // học phí
    const feeKeys = ['tuitionTotal', 'feeSchedule', 'extraFees', 'onlineHours'];
    if (feeKeys.some((k) => k in body)) {
      if (!feeEditor(u, id)) { if (feeKeys.some((k) => k in body && JSON.stringify(body[k]) !== JSON.stringify(before?.[k] ?? undefined) && !(k === 'tuitionTotal' && Number(body[k]) === Number(before?.[k] ?? 0)))) throw new ForbiddenException('Bạn không có quyền thay đổi học phí.'); }
      else {
        if ('tuitionTotal' in body) d.tuitionTotal = money(body.tuitionTotal, 'Tổng học phí');
        if ('feeSchedule' in body) d.feeSchedule = body.feeSchedule ?? null;
        if ('extraFees' in body) d.extraFees = body.extraFees ?? null;
      }
      if ('onlineHours' in body && isOffice(u)) d.onlineHours = money(body.onlineHours, 'Giờ lý thuyết online');
    }
    // trạng thái
    if ('status' in body && body.status !== before?.status) {
      const status = String(body.status);
      if (!STUDENT_STATUSES.includes(status)) throw new BadRequestException('Trạng thái không hợp lệ.');
      if ((APPROVAL.includes(status) || status === 'Lưu trữ') && !isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được duyệt hồ sơ.');
      if (status === 'Lưu trữ' && !isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được lưu trữ hồ sơ.');
      if (APPROVAL.includes(status)) {
        const miss = approvalMissing({ cccd: d.cccd ?? before?.cccd, dob: d.dob ?? before?.dob, phone: d.phone ?? before?.phone, email: d.email ?? before?.email, address: d.address ?? before?.address, licenseClass: d.licenseClass ?? before?.licenseClass, classId: 'classId' in d ? d.classId : before?.classId }, status);
        if (miss.length) throw new BadRequestException('Hồ sơ chưa đủ để duyệt: cần ' + miss.join(', ') + '.');
      }
      d.status = status;
    }
    // người phụ trách
    if (!before && isScheduler(u)) d.ownerId = u.entityId;
    else if ('ownerId' in body && isAdmin(u)) {
      const owner = intOrNull(body.ownerId);
      if (owner && (await this.prisma.staff.count({ where: { id: owner, role: 'sap_lich' } })) === 0) throw new BadRequestException('Người phụ trách phải là tài khoản Sắp lịch.');
      d.ownerId = owner;
    }
    return d;
  }

  async create(u: AuthUser, body: any) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền thêm học viên.');
    const d = await this.build(u, body, null);
    if (body.hoSoThu === true) d.data = { ...(d.data && typeof d.data === 'object' ? d.data : {}), hoSoThu: true };   // tạo thẳng hồ sơ thử
    const code = str(body.profileCode, 100);
    if (code && (await this.prisma.student.count({ where: { profileCode: code } }))) throw new BadRequestException('Mã hồ sơ đã tồn tại.');
    const created = await this.prisma.student.create({ data: { ...d, profileCode: code, status: d.status ?? 'Mới tiếp nhận', intakeDate: d.intakeDate ?? dateOrNull(nowVN().date) } });
    if (!code) await this.prisma.student.update({ where: { id: created.id }, data: { profileCode: 'HV-' + String(created.id).padStart(6, '0') } });
    if (body.username && body.password) await this.createAccount(created.id, String(body.username), String(body.password));
    await this.audit.log(u, 'create', 'hoc-vien', created.id, created.fullName);
    emitHoSoMoi(created.id);   // báo n8n ngay (chạy nền, chỉ khi tạo mới)
    return this.get(u, created.id);
  }

  async update(u: AuthUser, id: number, body: any) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền sửa học viên.');
    const before = await this.prisma.student.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không tìm thấy học viên.');
    const d = await this.build(u, { fullName: before.fullName, ...body }, before);
    if ('profileCode' in body) {
      const code = str(body.profileCode, 100);
      if (code && (await this.prisma.student.count({ where: { profileCode: code, id: { not: id } } }))) throw new BadRequestException('Mã hồ sơ đã tồn tại.');
      d.profileCode = code;
    }
    await this.prisma.student.update({ where: { id }, data: d });
    await this.audit.log(u, 'update', 'hoc-vien', id, d.fullName, { before });
    if ((d.homeProvince && d.homeProvince !== before.homeProvince) || ('address' in d && d.address !== before.address)) await capNhatDiemDen(this.prisma, { studentIds: [id] }).catch(() => undefined);
    return this.get(u, id);
  }

  /** Dấu vân tay hồ sơ: form gửi kèm khi lưu để phát hiện hai người cùng sửa. */
  revisionOf(s: any): string {
    const { id, createdAt, updatedAt, data, class: _c, course: _k, owner: _o, ...cols } = s; // chỉ các cột của hồ sơ, không kèm quan hệ
    const d = (data ?? {}) as any;
    return studentFingerprint(s.fullName, { ...Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v !== null && typeof v === 'object' ? JSON.stringify(v) : v])), rev: d.studentRevision ?? 0 });
  }

  /** Lưu trữ hồ sơ có đối chiếu revision và lý do; lịch sử học/hợp đồng/học phí được giữ nguyên. */
  async archiveWithReason(u: AuthUser, id: number, body: { revision?: string; reason?: string }) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được lưu trữ hồ sơ.');
    const found = await this.prisma.student.findUnique({ where: { id }, select: { id: true, classId: true } });
    if (!found || !(await this.scope.canSeeClass(u, found.classId))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const reason = str(body.reason, 2000);
    await withNamedLock(this.prisma, 'student-save', async (tx) => {
      const before = await tx.student.findUniqueOrThrow({ where: { id } });
      if (this.revisionOf(before) !== String(body.revision ?? '')) throw new BadRequestException('Hồ sơ đã thay đổi. Vui lòng mở lại trước khi lưu trữ.');
      if (!reason) throw new BadRequestException('Vui lòng ghi lý do lưu trữ.');
      const data: any = before.data && typeof before.data === 'object' && !Array.isArray(before.data) ? { ...(before.data as any) } : {};
      const after = { classId: before.classId, licenseClass: before.licenseClass, status: 'Lưu trữ' };
      data.events = [...(Array.isArray(data.events) ? data.events : []), { at: new Date().toISOString(), actor: u.entityId, name: before.fullName, reason, changes: studentChanges(before, after) }];
      data.studentRevision = (Number(data.studentRevision) || 0) + 1;
      await tx.student.update({ where: { id }, data: { status: 'Lưu trữ', data } });
    });
    await this.audit.log(u, 'archive', 'hoc-vien', id, undefined, { reason });
    return { ok: true };
  }

  async archive(u: AuthUser, id: number) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được lưu trữ hồ sơ.');
    const s = await this.prisma.student.update({ where: { id }, data: { status: 'Lưu trữ' } });
    await this.audit.log(u, 'archive', 'hoc-vien', id, s.fullName);
    return { ok: true };
  }

  /** Gán hàng loạt người phụ trách (chỉ quản trị viên). */
  async bulkOwner(u: AuthUser, ids: number[], ownerId: number | null) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên.');
    if (ownerId && (await this.prisma.staff.count({ where: { id: ownerId, role: 'sap_lich' } })) === 0) throw new BadRequestException('Người phụ trách phải là tài khoản Sắp lịch.');
    const clean = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!clean.length) throw new BadRequestException('Chọn ít nhất một học viên.');
    const r = await this.prisma.student.updateMany({ where: { id: { in: clean } }, data: { ownerId } });
    await this.audit.log(u, 'bulk-owner', 'hoc-vien', 0, `${r.count} học viên`);
    return { updated: r.count };
  }

  async createAccount(studentId: number, username: string, password: string) {
    if (password.length < 6) throw new BadRequestException('Mật khẩu tối thiểu 6 ký tự.');
    if (await this.prisma.account.count({ where: { username } })) throw new BadRequestException('Tên đăng nhập đã tồn tại.');
    await this.prisma.account.create({ data: { username, passwordHash: hashPassword(password), role: 'hoc_vien', entityId: studentId } });
  }

  /** Danh sách học viên rút gọn kèm tiến độ thực hành (dùng cho Lịch tổng). */
  async options(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u);
    const rows = await this.prisma.student.findMany({ where: { status: { notIn: INACTIVE_STATUSES }, classId: vis === null ? { not: null } : { in: vis } }, orderBy: { fullName: 'asc' }, take: 1000, select: { id: true, fullName: true, classId: true, status: true, ownerId: true } });
    const out = [];
    for (const [i, s] of rows.entries()) {
      const prog: Record<string, any> = {};
      if (i < 400) {
        const p = await this.progress.forStudent(s.id);
        for (const it of p?.items ?? []) if (['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu'].includes(it.row.loai)) prog[it.row.loai] = { have: it.value, need: it.row.so_luong, unit: it.row.don_vi === 'gio' ? 'giờ' : it.row.don_vi === 'km' ? 'km' : 'buổi' };
      }
      out.push({ id: s.id, name: s.fullName, classId: s.classId, active: ['Đã duyệt hồ sơ', 'Đang học', 'Chờ thi'].includes(s.status), ownerId: s.ownerId, prog });
    }
    return out;
  }
}
