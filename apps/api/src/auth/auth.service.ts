import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './access';
import { ROLES } from '../common/constants';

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
  async login(username: string, password: string): Promise<{ token?: string; user?: AuthUser; error?: 'invalid' | 'locked' }> {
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
    return { token: this.jwt.sign({ sub: account.id }), user };
  }

  /** Nạp người dùng hiện tại từ tài khoản (mỗi yêu cầu, để khóa/đổi quyền có hiệu lực ngay). */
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
    return { accountId: a.id, role: a.role, entityId: a.entityId, name: st.fullName, username: a.username, superAdmin: a.role === ROLES.ADMIN ? await this.isSuperAdmin(st.id, st.superAdmin) : false, modulePermissions: perms };
  }

  /** Quản trị viên cấp cao: được đánh dấu, hoặc (khi chưa ai được đánh dấu) quản trị viên tạo sớm nhất. */
  private async isSuperAdmin(staffId: number, flagged: boolean) {
    if (flagged) return true;
    if (await this.prisma.staff.count({ where: { superAdmin: true } })) return false;
    const first = await this.prisma.staff.findFirst({ where: { role: ROLES.ADMIN }, orderBy: { id: 'asc' }, select: { id: true } });
    return first?.id === staffId;
  }
}
