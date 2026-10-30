import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { Response } from 'express';
import { AuthService } from './auth.service';
import { COOKIE } from './auth.guard';
import { CurrentUser, Public } from './decorators';
import { AuthUser, isStudent } from './access';
import { buildMenu, tabsFor, TAB_GROUPS } from './menu';
import { SCHEDULER_PAGES } from '../common/constants';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('login') @HttpCode(200)
  async login(@Body() body: { username: string; password: string }, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.login(body?.username, body?.password);
    if (r.error === 'locked') { res.status(423); return { message: 'Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau 15 phút.' }; }
    if (!r.token) { res.status(401); return { message: 'Sai tên đăng nhập hoặc mật khẩu.' }; }
    res.cookie(COOKIE, r.token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 12 * 3600_000, path: '/' });
    return this.profile(r.user!);
  }

  @Public() @Post('logout') @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) { res.clearCookie(COOKIE, { path: '/' }); return { ok: true }; }

  @Get('me')
  me(@CurrentUser() u: AuthUser) { return this.profile(u); }

  private profile(u: AuthUser) {
    const tabs: Record<string, ReturnType<typeof tabsFor>> = {};
    for (const g of Object.keys(TAB_GROUPS)) tabs[g] = tabsFor(u, g);
    return { id: u.entityId, name: u.name, username: u.username, role: u.role, superAdmin: u.superAdmin, isStudent: isStudent(u),
      roleLabel: { admin: u.superAdmin ? 'Quản trị viên cấp cao' : 'Quản trị viên', giao_vien: 'Giáo viên', sap_lich: 'Sắp lịch', hoc_vien: 'Học viên' }[u.role] ?? u.role,
      menu: buildMenu(u), tabs, schedulerPages: u.role === 'sap_lich' ? SCHEDULER_PAGES : undefined };
  }
}
