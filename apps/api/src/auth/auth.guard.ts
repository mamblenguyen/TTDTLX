import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { ACCESS, ADMIN_ONLY, IS_PUBLIC, OFFICE, STAFF_ONLY, STUDENT_ONLY } from './decorators';
import { canAccess, isAdmin, isOffice, isStudent } from './access';
import { BranchService, BRANCH_COOKIE } from '../common/branch.service';
import { setActor, setBranchScope } from '../common/request-context';

export const COOKIE = 'dtlx_token';

/** Bảo vệ toàn bộ API: bắt buộc đăng nhập (trừ @Public) và kiểm tra quyền theo decorator của từng điểm vào. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private auth: AuthService, private branches: BranchService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const header = String(req.headers?.authorization ?? '');
    const token = req.cookies?.[COOKIE] ?? (header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!token) throw new UnauthorizedException('Chưa đăng nhập.');
    let sub: number, stamp = '';
    try { const p = this.jwt.verify<{ sub: number; ah?: string }>(token); sub = p.sub; stamp = p.ah ?? ''; } catch { throw new UnauthorizedException('Phiên đăng nhập hết hạn.'); }
    if (!(await this.auth.stampMatches(sub, stamp))) throw new UnauthorizedException('Phiên đăng nhập hết hạn.');
    const user = await this.auth.loadUser(sub);
    if (!user) throw new UnauthorizedException('Tài khoản không còn hiệu lực.');
    req.user = user;
    setBranchScope(await this.branches.scopeFor(user, req.cookies?.[BRANCH_COOKIE])); setActor(user.name);
    const get = <T>(k: string) => this.reflector.getAllAndOverride<T>(k, targets);
    if (get<boolean>(STUDENT_ONLY) && !isStudent(user)) throw new ForbiddenException('Chỉ dành cho học viên.');
    if (get<boolean>(STAFF_ONLY) && isStudent(user)) throw new ForbiddenException('Không có quyền.');
    if (get<boolean>(ADMIN_ONLY) && !isAdmin(user)) throw new ForbiddenException('Chỉ quản trị viên.');
    if (get<boolean>(OFFICE) && !isOffice(user)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const slugs = get<string[]>(ACCESS);
    if (slugs?.length && !slugs.some((s) => canAccess(user, s))) throw new ForbiddenException('Bạn không có quyền truy cập mục này.');
    return true;
  }
}
