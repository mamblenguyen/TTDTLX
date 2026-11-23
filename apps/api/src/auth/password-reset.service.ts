import { BadRequestException, Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { NotifyService } from '../common/notify.service';
import { Public } from './decorators';
import { hashPassword, jwtSecret } from './auth.service';
import { ROLES } from '../common/constants';

interface Otp { h: string; exp: number; tries: number; sent: number[] }
const TTL = 10 * 60_000, MAX_TRIES = 5, MAX_PER_HOUR = 3;
const GENERIC = 'Nếu thông tin khớp với hồ sơ, mã xác nhận gồm 6 chữ số đã được gửi tới số điện thoại (hoặc email) của học viên. Mã có hiệu lực 10 phút.';
const digits = (s: unknown) => String(s ?? '').replace(/[^0-9]/g, '');
/** Hai số điện thoại là cùng một số nếu 9 chữ số cuối trùng (0912… = 84912… = +84912…). */
const samePhone = (a: string, b: string) => a.length >= 9 && b.length >= 9 && a.slice(-9) === b.slice(-9);

/** Học viên tự đặt lại mật khẩu bằng mã xác nhận gửi tới số điện thoại trong hồ sơ. Chỉ tài khoản học viên; nhân viên liên hệ quản trị. */
@Injectable()
export class PasswordResetService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private notify: NotifyService) {}
  private key = (accountId: number) => `otp:${accountId}`;
  private hash = (accountId: number, code: string) => createHmac('sha256', jwtSecret()).update(`otp:${accountId}:${code}`).digest('hex');

  async request(username: unknown, phone: unknown) {
    const name = String(username ?? '').trim(), ph = digits(phone);
    if (!name || ph.length < 9) throw new BadRequestException('Hãy nhập tên đăng nhập và số điện thoại đã đăng ký với trung tâm.');
    const account = await this.prisma.account.findFirst({ where: { username: name, role: ROLES.STUDENT, active: true } });
    if (!account) return { message: GENERIC };
    const st = await this.prisma.student.findUnique({ where: { id: account.entityId }, select: { phone: true, email: true, fullName: true } });
    if (!st || !samePhone(digits(st.phone), ph)) return { message: GENERIC };
    const cur = await this.settings.get<Otp>(this.key(account.id)), now = Date.now(), recent = (cur?.sent ?? []).filter((t) => now - t < 3600_000);
    if (recent.length >= MAX_PER_HOUR) return { message: GENERIC };   // giới hạn số lần gửi; không tiết lộ
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.settings.set(null, this.key(account.id), { h: this.hash(account.id, code), exp: now + TTL, tries: 0, sent: [...recent, now] } satisfies Otp);
    await this.notify.sendCode(st.phone, st.email, st.fullName, `Mã xác nhận đặt lại mật khẩu của bạn là ${code}. Có hiệu lực 10 phút. Không chia sẻ mã này cho ai.`).catch(() => false);
    return { message: GENERIC };
  }

  async reset(username: unknown, code: unknown, password: unknown) {
    const name = String(username ?? '').trim(), c = digits(code), pw = String(password ?? '');
    const bad = new BadRequestException('Mã xác nhận không đúng hoặc đã hết hạn. Hãy yêu cầu mã mới.');
    if (!name || c.length !== 6) throw bad;
    if (pw.length < 6 || pw.length > 72) throw new BadRequestException('Mật khẩu mới cần từ 6 đến 72 ký tự.');
    const account = await this.prisma.account.findFirst({ where: { username: name, role: ROLES.STUDENT, active: true } });
    if (!account) throw bad;
    const otp = await this.settings.get<Otp>(this.key(account.id));
    if (!otp?.h || otp.exp < Date.now() || otp.tries >= MAX_TRIES) throw bad;
    const a = Buffer.from(this.hash(account.id, c)), b = Buffer.from(otp.h);
    if (a.length !== b.length || !timingSafeEqual(a, b)) { await this.settings.set(null, this.key(account.id), { ...otp, tries: otp.tries + 1 }); throw bad; }
    await this.prisma.account.update({ where: { id: account.id }, data: { passwordHash: hashPassword(pw), failedAttempts: 0, lockedUntil: null } });
    await this.settings.set(null, this.key(account.id), { h: '', exp: 0, tries: MAX_TRIES, sent: otp.sent });   // dùng một lần
    return { ok: true, message: 'Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.' };
  }
}

@Controller('auth')
export class PasswordResetController {
  constructor(private s: PasswordResetService) {}
  @Public() @Post('forgot') @HttpCode(200) forgot(@Body() b: any) { return this.s.request(b?.username, b?.phone); }
  @Public() @Post('reset') @HttpCode(200) reset(@Body() b: any) { return this.s.reset(b?.username, b?.code, b?.password); }
}
