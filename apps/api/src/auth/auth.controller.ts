import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService, csrfOf } from './auth.service';
import { COOKIE } from './auth.guard';
import { CurrentUser, Public } from './decorators';
import { AuthUser, canAccess, isStudent, schedulerPagesOf } from './access';
import { buildMenu, tabsFor, TAB_GROUPS } from './menu';
import { MODULES } from '../common/constants';

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('login') @HttpCode(200)
  async login(@Body() body: { username: string; password: string; remember?: unknown }, @Res({ passthrough: true }) res: Response) {
    const remember = body?.remember === true || body?.remember === '1' || body?.remember === 'on';
    const r = await this.auth.login(body?.username, body?.password, remember);
    if (r.error === 'locked') { res.status(423); return { message: 'Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau 15 phút.' }; }
    if (!r.token) { res.status(401); return { message: 'Sai tên đăng nhập hoặc mật khẩu.' }; }
    this.setCookie(res, r.token, remember);
    return this.profile(r.user!, r.token);
  }

  /** Đăng nhập cho ứng dụng di động (học viên): trả token trong nội dung, không đặt cookie. Gửi lại bằng header `Authorization: Bearer`. */
  @Public() @Post('mobile-login') @HttpCode(200)
  async mobileLogin(@Body() body: { username: string; password: string }, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.login(body?.username, body?.password, true);
    if (r.error === 'locked') { res.status(423); return { message: 'Tài khoản tạm khóa do nhập sai nhiều lần. Thử lại sau 15 phút.' }; }
    if (!r.token) { res.status(401); return { message: 'Sai tên đăng nhập hoặc mật khẩu.' }; }
    if (!isStudent(r.user!)) { res.status(403); return { message: 'Ứng dụng này dành cho học viên. Nhân viên vui lòng dùng trang web.' }; }
    return { token: r.token, ...this.profile(r.user!, r.token) };
  }

  /** Mặc định 12 giờ; ghi nhớ đăng nhập (người dùng tự chọn trên máy cá nhân) 30 ngày. */
  private setCookie(res: Response, token: string, remember = false) { res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: (remember ? 30 * 24 : 12) * 3600_000, path: '/' }); }

  @Public() @Get('status')
  async status() { return { hasStaff: await this.auth.hasStaff() }; }

  /** Lần đầu cài đặt: tạo quản trị viên cấp cao đầu tiên rồi đăng nhập. */
  @Public() @Post('bootstrap') @HttpCode(200)
  async bootstrap(@Body() b: { fullName: string; username: string; password: string }, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.bootstrapAdmin(b?.fullName, b?.username, b?.password);
    this.setCookie(res, r.token!);
    return this.profile(r.user!, r.token!);
  }

  @Public() @Post('logout') @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) { res.clearCookie(COOKIE, { path: '/' }); return { ok: true }; }

  /** Mọi vai trò tự đổi mật khẩu của mình. Đặt lại cookie phiên mới để thiết bị đang dùng không bị đăng xuất. */
  @Post('change-password') @HttpCode(200)
  async changePassword(@CurrentUser() u: AuthUser, @Body() b: { current_password?: string; new_password?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const h = String(req.headers?.authorization ?? '');
    const old = (req as any).cookies?.[COOKIE] ?? (h.startsWith('Bearer ') ? h.slice(7) : '');
    const r = await this.auth.changePassword(u.accountId, b?.current_password, b?.new_password, old);
    this.setCookie(res, r.token, r.remember);
    return { ok: true, token: r.token, message: 'Đã đổi mật khẩu.' };
  }

  @Get('me')
  me(@CurrentUser() u: AuthUser, @Req() req: Request) {
    const h = String(req.headers?.authorization ?? '');
    return this.profile(u, (req as any).cookies?.[COOKIE] ?? (h.startsWith('Bearer ') ? h.slice(7) : ''));
  }

  private profile(u: AuthUser, token: string) {
    const tabs: Record<string, ReturnType<typeof tabsFor>> = {};
    for (const g of Object.keys(TAB_GROUPS)) tabs[g] = tabsFor(u, g);
    return { id: u.entityId, name: u.name, username: u.username, role: u.role, superAdmin: u.superAdmin, isStudent: isStudent(u),
      roleLabel: { admin: u.superAdmin ? 'Quản trị viên cấp cao' : 'Quản trị viên', giao_vien: 'Giáo viên', sap_lich: 'Sắp lịch', hoc_vien: 'Học viên' }[u.role] ?? u.role,
      menu: buildMenu(u), tabs, schedulerPages: u.role === 'sap_lich' ? schedulerPagesOf(u) : undefined,
      /** Các module (slug) tài khoản này được vào – dùng để dựng menu/tab phía giao diện. */
      access: Object.keys(MODULES).filter((m) => canAccess(u, m)), csrf: csrfOf(token) };
  }
}
