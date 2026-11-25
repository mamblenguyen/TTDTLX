import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './access';
import { ROLES } from '../common/constants';

/** Khóa ký phiên – dùng chung cho JWT và CSRF. Production bắt buộc đặt JWT_SECRET (xem auth.module). */
export const jwtSecret = () => process.env.JWT_SECRET || 'dev-only-secret-change-me-please-32chars';
/** Mã CSRF gắn với phiên đăng nhập (token JWT): form HTML gửi lên phải kèm đúng mã này. */
/** sha256(password_hash) rút gọn: đổi mật khẩu thì dấu đổi theo, các phiên cũ tự hết hiệu lực (bản gốc lưu hash này trong session). */
export const passwordStamp = (hash: string) => createHash('sha256').update(hash).digest('hex').slice(0, 24);
export const csrfOf = (token: string) => createHmac('sha256', jwtSecret()).update('dtlx-csrf:' + token).digest('hex');
export const csrfValid = (token: string, given: unknown) => { const a = Buffer.from(csrfOf(token)), b = Buffer.from(String(given ?? '')); return a.length === b.length && timingSafeEqual(a, b); };
export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

/** Mật khẩu của bản WordPress là bcrypt "$2y$" (PHP); bcryptjs đọc được sau khi đổi tiền tố thành "$2a$". */
export function verifyPassword(plain: string, hash: string): boolean {
  if (!plain || !hash) return false;
  return bcrypt.compareSync(plain, hash.replace(/^\$2y\$/, '$2a$'));
}
export const hashPassword = (plain: string) => bcrypt.hashSync(plain, 10);

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  /** Đăng nhập: khóa 15 phút sau 5 lần sai; trả về token hoặc mã lỗi. */
  async login(username: string, password: string, remember = false): Promise<{ token?: string; user?: AuthUser; error?: 'invalid' | 'locked' }> {
    const name = String(username ?? '').trim();
    if (!name || !password) return { error: 'invalid' };
    const account = await this.prisma.account.findFirst({ where: { username: name, active: true } });
    if (!account) return { error: 'invalid' };
    if (account.lockedUntil && account.lockedUntil > new Date()) return { error: 'locked' };
    if (!verifyPassword(password, account.passwordHash)) {
      const attempts = account.failedAttempts + 1;
      const lock = attempts >= MAX_ATTEMPTS;
      await this.prisma.account.update({ where: { id: account.id }, data: { failedAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null } });
      return { error: lock ? 'locked' : 'invalid' };
    }
    await this.prisma.account.update({ where: { id: account.id }, data: { failedAttempts: 0, lockedUntil: null, lastLogin: new Date() } });
    const user = await this.loadUser(account.id);
    if (!user) return { error: 'invalid' };
    return { token: this.jwt.sign({ sub: account.id, ah: passwordStamp(account.passwordHash) }, remember ? { expiresIn: '30d' } : undefined), user };
  }

  /** Tự đổi mật khẩu khi đang đăng nhập. Sai mật khẩu hiện tại được tính vào số lần nhập sai (khóa 15 phút sau 5 lần). Trả token mới vì dấu mật khẩu đổi: các thiết bị khác phải đăng nhập lại. */
  async changePassword(accountId: number, current: unknown, next: unknown, oldToken = ''): Promise<{ token: string; remember: boolean }> {
    const cur = String(current ?? ''), nw = String(next ?? '');
    if (!cur) throw new BadRequestException('Vui lòng nhập mật khẩu hiện tại.');
    if (nw.length < 6) throw new BadRequestException('Mật khẩu mới tối thiểu 6 ký tự.');
    if (nw.length > 200) throw new BadRequestException('Mật khẩu mới quá dài.');
    if (nw === cur) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại.');
    const a = await this.prisma.account.findUnique({ where: { id: accountId } });
    if (!a || !a.active) throw new BadRequestException('Tài khoản không hợp lệ.');
    if (a.lockedUntil && a.lockedUntil > new Date()) throw new BadRequestException('Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau 15 phút.');
    if (!verifyPassword(cur, a.passwordHash)) {
      const attempts = a.failedAttempts + 1, lock = attempts >= MAX_ATTEMPTS;
      await this.prisma.account.update({ where: { id: a.id }, data: { failedAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null } });
      throw new BadRequestException(lock ? 'Nhập sai nhiều lần, tài khoản tạm khóa 15 phút.' : 'Mật khẩu hiện tại không đúng.');
    }
    const hash = hashPassword(nw);
    await this.prisma.account.update({ where: { id: a.id }, data: { passwordHash: hash, failedAttempts: 0, lockedUntil: null } });
    let remember = false;
    try { const p: any = this.jwt.decode(oldToken); remember = !!p?.exp && !!p?.iat && p.exp - p.iat > 24 * 3600; } catch { /* phiên thường */ }
    return { token: this.jwt.sign({ sub: a.id, ah: passwordStamp(hash) }, remember ? { expiresIn: '30d' } : undefined), remember };
  }

  /** Hệ thống đã có nhân viên chưa (chưa có thì trang đăng nhập hiện form tạo quản trị viên đầu tiên). */
  async hasStaff(): Promise<boolean> { return (await this.prisma.staff.count()) > 0; }

  /** Tạo quản trị viên cấp cao đầu tiên khi hệ thống chưa có ai, rồi đăng nhập luôn. */
  async bootstrapAdmin(fullName: string, username: string, password: string) {
    const name = String(fullName ?? '').trim(), user = String(username ?? '').trim();
    if (!name || !user || String(password ?? '').length < 6) throw new BadRequestException('Vui lòng nhập đầy đủ Họ tên, Tên đăng nhập, và Mật khẩu tối thiểu 6 ký tự.');
    const created = await this.prisma.$transaction(async (tx) => {
      if ((await tx.staff.count()) > 0) throw new BadRequestException('Hệ thống đã có tài khoản. Hãy đăng nhập.');
      const st = await tx.staff.create({ data: { fullName: name.slice(0, 255), role: ROLES.ADMIN, superAdmin: true } });
      return tx.account.create({ data: { username: user.slice(0, 100), passwordHash: hashPassword(String(password)), role: ROLES.ADMIN, entityId: st.id } });
    });
    return this.login(created.username, String(password));
  }

  /** Nạp người dùng hiện tại từ tài khoản (mỗi yêu cầu, để khóa/đổi quyền có hiệu lực ngay). */
  /** Dấu mật khẩu trong token phải khớp mật khẩu hiện tại (đổi mật khẩu → phiên cũ hết hiệu lực). */
  async stampMatches(accountId: number, stamp: string): Promise<boolean> {
    const a = await this.prisma.account.findUnique({ where: { id: accountId }, select: { passwordHash: true } });
    return !!a && !!stamp && stamp === passwordStamp(a.passwordHash);
  }

  async loadUser(accountId: number): Promise<AuthUser | null> {
    const a = await this.prisma.account.findUnique({ where: { id: accountId } });
    if (!a || !a.active) return null;
    if (a.role === ROLES.STUDENT) {
      const s = await this.prisma.student.findUnique({ where: { id: a.entityId }, select: { fullName: true, status: true } });
      if (!s) return null;
      return { accountId: a.id, role: a.role, entityId: a.entityId, name: s.fullName, username: a.username, superAdmin: false, modulePermissions: null };
    }
    const st = await this.prisma.staff.findUnique({ where: { id: a.entityId } });
    if (!st || st.workStatus === 'Ngừng công tác') return null;
    const perms = Array.isArray(st.modulePermissions) ? (st.modulePermissions as string[]) : null;
    return { accountId: a.id, role: a.role, entityId: a.entityId, name: st.fullName, username: a.username, superAdmin: a.role === ROLES.ADMIN ? await this.isSuperAdmin(st.id, st.superAdmin) : false, modulePermissions: perms, branchIds: Array.isArray(st.branchIds) ? (st.branchIds as any[]).map(Number).filter((x) => x > 0) : null };
  }

  /** Quản trị viên cấp cao: được đánh dấu, hoặc (khi chưa ai được đánh dấu) quản trị viên tạo sớm nhất. */
  private async isSuperAdmin(staffId: number, flagged: boolean) {
    if (flagged) return true;
    if (await this.prisma.staff.count({ where: { superAdmin: true } })) return false;
    const first = await this.prisma.staff.findFirst({ where: { role: ROLES.ADMIN }, orderBy: { id: 'asc' }, select: { id: true } });
    return first?.id === staffId;
  }
}
