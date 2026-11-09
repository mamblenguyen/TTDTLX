/** views/dang-nhap.php – đăng nhập, hoặc tạo quản trị viên đầu tiên khi hệ thống chưa có ai. */
import { esc, url } from '../html';
import { Ctx, api, callApi, clientIp, newToken } from '../session';
import { CSS_HEAD } from '../layout';

export const LOGIN_CSRF_COOKIE = 'dtlx_login_csrf';

function page(c: Ctx, hasStaff: boolean, error: string, csrf: string): string {
  const title = hasStaff ? 'Đăng nhập' : 'Khởi tạo tài khoản Quản trị viên';
  const field = (id: string, label: string, type = 'text', extra = '') => `<div class="dtlx-qldt-field"><label for="${id}">${label}</label><input type="${type}" id="${id}" name="${id}" required${extra}></div>`;
  const csrfField = `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">`;
  const form = hasStaff
    ? `<form method="post">${field('username', 'Tên đăng nhập', 'text', ' autofocus')}${field('password', 'Mật khẩu', 'password')}${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Đăng nhập</button></form>`
    : `<form method="post">${field('ho_ten', 'Họ tên', 'text', ' autofocus')}${field('username', 'Tên đăng nhập')}${field('password', 'Mật khẩu (tối thiểu 6 ký tự)', 'password', ' minlength="6"')}${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Tạo tài khoản Quản trị viên</button></form>`;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title} — Quản lý đào tạo</title>
<link rel="stylesheet" href="/legacy/${CSS_HEAD[0]}.css?ver=1">
</head>
<body class="dtlx-qldt-body">
<div class="dtlx-qldt-login-wrap">
<div class="dtlx-qldt-login-card">
<h1 class="dtlx-qldt-login-title">${esc(c.siteName)}</h1>
<p class="dtlx-qldt-login-subtitle">${hasStaff ? 'Đăng nhập dành cho Quản trị viên, Giáo viên và Học viên' : 'Chưa có tài khoản nào — tạo tài khoản Quản trị viên đầu tiên'}</p>
${error ? `<div class="dtlx-qldt-login-error">${esc(error)}</div>` : ''}
${form}
</div>
</div>
</body>
</html>
`;
}

const cookieHeader = (token: string) => `${LOGIN_CSRF_COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Lax`;
const readCookie = (c: Ctx, name: string) => (c.cookie.split(/;\s*/).find((x) => x.startsWith(name + '=')) ?? '').slice(name.length + 1);
const html = (body: string, setCookies: string[] = []) => { const h = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); for (const s of setCookies) h.append('set-cookie', s); return new Response(body, { headers: h }); };

export async function get(c: Ctx): Promise<Response> {
  if (c.me) return redirect(c, url('dashboard'));
  const hasStaff = !!(await callApi(c.cookie, '/auth/status')).data.hasStaff;
  const token = newToken();
  return html(page(c, hasStaff, c.q.get('msg') ?? '', token), [cookieHeader(token)]);
}

export function redirect(c: Ctx, to: string, setCookies: string[] = []): Response {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const s of setCookies) h.append('set-cookie', s);
  return new Response(null, { status: 303, headers: h });
}

export async function post(c: Ctx, form: FormData): Promise<Response> {
  if (c.me) return redirect(c, url('dashboard'));
  const hasStaff = !!(await callApi(c.cookie, '/auth/status')).data.hasStaff;
  const token = newToken();
  const fail = (msg: string) => html(page(c, hasStaff, msg, token), [cookieHeader(token)]);
  const mine = readCookie(c, LOGIN_CSRF_COOKIE);
  if (!mine || mine !== String(form.get('dtlx_qldt_csrf') ?? '')) return fail('Phiên làm việc hết hạn, vui lòng thử lại.');
  const username = String(form.get('username') ?? ''), password = String(form.get('password') ?? '');
  if (!hasStaff) {
    const r = await callApi(c.cookie, '/auth/bootstrap', { ip: clientIp(c.req), body: { fullName: String(form.get('ho_ten') ?? ''), username, password } });
    return r.status === 200 ? redirect(c, url('dashboard'), r.setCookies) : fail(r.data?.message || 'Có lỗi xảy ra, vui lòng thử lại.');
  }
  const r = await callApi(c.cookie, '/auth/login', { ip: clientIp(c.req), body: { username, password } });
  if (r.status === 200) return redirect(c, url('dashboard'), r.setCookies);
  return fail(r.status === 423 ? 'Tài khoản tạm khoá do đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' : 'Sai tên đăng nhập hoặc mật khẩu.');
}

export async function logout(c: Ctx): Promise<Response> {
  const r = c.cookie ? await api(c, '/auth/logout', { method: 'POST', body: {} }).catch(() => null) : null;
  return redirect(c, url('dang-nhap'), r?.setCookies ?? []);
}
