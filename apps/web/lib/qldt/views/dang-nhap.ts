/** views/dang-nhap.php – đăng nhập, hoặc tạo quản trị viên đầu tiên khi hệ thống chưa có ai. */
import { esc, url } from '../html';
import { Ctx, api, callApi, clientIp, newToken } from '../session';
import { CSS_HEAD } from '../layout';

export const LOGIN_CSRF_COOKIE = 'dtlx_login_csrf';

function page(c: Ctx, hasStaff: boolean, error: string, csrf: string, ok = ''): string {
  const title = hasStaff ? 'Đăng nhập' : 'Khởi tạo tài khoản Quản trị viên';
  const field = (id: string, label: string, type = 'text', extra = '') => `<div class="dtlx-qldt-field"><label for="${id}">${label}</label><input type="${type}" id="${id}" name="${id}" required${extra}></div>`;
  const csrfField = `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">`;
  const form = hasStaff
    ? `<form method="post">${field('username', 'Tên đăng nhập', 'text', ' autofocus')}${field('password', 'Mật khẩu', 'password')}<label class="dtlx-login-remember"><input type="checkbox" name="remember" value="1"> Ghi nhớ đăng nhập trên máy này (30 ngày) — chỉ chọn trên máy của bạn</label>${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Đăng nhập</button></form><p class="dtlx-login-help"><a href="${esc(url('quen-mat-khau'))}">Quên mật khẩu? (dành cho học viên)</a><br>Giáo viên, nhân viên quên mật khẩu: liên hệ quản trị viên.</p>`
    : `<form method="post">${field('ho_ten', 'Họ tên', 'text', ' autofocus')}${field('username', 'Tên đăng nhập')}${field('password', 'Mật khẩu (tối thiểu 6 ký tự)', 'password', ' minlength="6"')}${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Tạo tài khoản Quản trị viên</button></form>`;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" type="image/png" sizes="192x192" href="/legacy/icons/icon-192.png">
<link rel="manifest" href="/admin/manifest.webmanifest">
<meta name="theme-color" content="#0d2b6b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="QL đào tạo">
<link rel="apple-touch-icon" href="/legacy/icons/apple-touch-icon.png">
<title>${title} — Quản lý đào tạo</title>
<link rel="stylesheet" href="/legacy/${CSS_HEAD[0]}.css?ver=21">
<style>.dtlx-login-remember{display:flex;gap:8px;align-items:flex-start;margin:4px 0 14px;font-size:14px;color:#334155;line-height:1.4}.dtlx-login-remember input{margin-top:3px;width:18px;height:18px}.dtlx-login-help{margin:16px 0 0;text-align:center;font-size:14px;color:#475569;line-height:1.6}.dtlx-login-help a{color:#0d2b6b;font-weight:700}.dtlx-login-ok{background:#e6f5ec;color:#116a39;padding:10px 14px;border-radius:8px;font-size:14px;margin-bottom:16px}</style>
</head>
<body class="dtlx-qldt-body">
<div class="dtlx-qldt-login-wrap">
<div class="dtlx-qldt-login-card">
<img class="dtlx-qldt-login-logo" src="/legacy/icons/logo-source.png" alt="" width="84" height="84">
<h1 class="dtlx-qldt-login-title">${esc(c.siteName)}</h1>
<p class="dtlx-qldt-login-subtitle">${hasStaff ? 'Đăng nhập dành cho Quản trị viên, Giáo viên và Học viên' : 'Chưa có tài khoản nào — tạo tài khoản Quản trị viên đầu tiên'}</p>
${error ? `<div class="dtlx-qldt-login-error" role="alert">${esc(error)}</div>` : ''}${ok ? `<div class="dtlx-login-ok" role="status">${esc(ok)}</div>` : ''}
${form}
</div>
</div>
<script src="/legacy/js/qldt-pwa.js?ver=21"></script>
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
  // Giữ nguyên mã đã có: mở thêm tab / cửa sổ ứng dụng không làm hỏng biểu mẫu đang mở ở tab khác.
  const existing = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(existing) ? existing : newToken();
  const good = c.q.get('type') === 'success', m = c.q.get('msg') ?? '';
  return html(page(c, hasStaff, good ? '' : m, token, good ? m : ''), token === existing ? [] : [cookieHeader(token)]);
}

export function redirect(c: Ctx, to: string, setCookies: string[] = []): Response {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  for (const s of setCookies) h.append('set-cookie', s);
  return new Response(null, { status: 303, headers: h });
}

export async function post(c: Ctx, form: FormData): Promise<Response> {
  if (c.me) return redirect(c, url('dashboard'));
  const hasStaff = !!(await callApi(c.cookie, '/auth/status')).data.hasStaff;
  const mine = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(mine) ? mine : newToken();
  const fail = (msg: string) => html(page(c, hasStaff, msg, token), token === mine ? [] : [cookieHeader(token)]);
  if (!mine || mine !== String(form.get('dtlx_qldt_csrf') ?? '')) return fail('Trang đã mở quá lâu. Hãy tải lại trang rồi thử lại.');
  const username = String(form.get('username') ?? ''), password = String(form.get('password') ?? '');
  if (!hasStaff) {
    const r = await callApi(c.cookie, '/auth/bootstrap', { ip: clientIp(c.req), body: { fullName: String(form.get('ho_ten') ?? ''), username, password } });
    return r.status === 200 ? redirect(c, url('dashboard'), r.setCookies) : fail(r.data?.message || 'Có lỗi xảy ra, vui lòng thử lại.');
  }
  const r = await callApi(c.cookie, '/auth/login', { ip: clientIp(c.req), body: { username, password, remember: form.get('remember') === '1' } });
  if (r.status === 200) return redirect(c, url('dashboard'), r.setCookies);
  return fail(r.status === 423 ? 'Tài khoản tạm khoá do đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' : 'Sai tên đăng nhập hoặc mật khẩu.');
}

export async function logout(c: Ctx): Promise<Response> {
  const r = c.cookie ? await api(c, '/auth/logout', { method: 'POST', body: {} }).catch(() => null) : null;
  return redirect(c, url('dang-nhap'), r?.setCookies ?? []);
}


/* ---------- Quên mật khẩu (học viên tự đặt lại bằng mã gửi tới số điện thoại trong hồ sơ) ---------- */
function forgotPage(c: Ctx, step: 1 | 2, username: string, csrf: string, error = '', ok = ''): string {
  const csrfField = `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">`;
  const f = (id: string, label: string, type = 'text', extra = '') => `<div class="dtlx-qldt-field"><label for="${id}">${label}</label><input type="${type}" id="${id}" name="${id}" required${extra}></div>`;
  const form = step === 1
    ? `<form method="post"><input type="hidden" name="buoc" value="gui">${f('username', 'Tên đăng nhập', 'text', ' autofocus autocomplete="username"')}${f('phone', 'Số điện thoại đã đăng ký với trung tâm', 'tel', ' inputmode="tel" autocomplete="tel"')}${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Gửi mã xác nhận</button></form>`
    : `<form method="post"><input type="hidden" name="buoc" value="doi"><input type="hidden" name="username" value="${esc(username)}">${f('code', 'Mã xác nhận 6 chữ số', 'text', ' inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autofocus autocomplete="one-time-code"')}${f('password', 'Mật khẩu mới (tối thiểu 6 ký tự)', 'password', ' minlength="6" autocomplete="new-password"')}${f('password2', 'Nhập lại mật khẩu mới', 'password', ' minlength="6" autocomplete="new-password"')}${csrfField}<button type="submit" class="dtlx-qldt-login-submit">Đặt lại mật khẩu</button></form><p class="dtlx-login-help"><a href="${esc(url('quen-mat-khau'))}">Chưa nhận được mã? Gửi lại</a></p>`;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0d2b6b">
<title>Quên mật khẩu — Quản lý đào tạo</title>
<link rel="icon" type="image/png" sizes="192x192" href="/legacy/icons/icon-192.png">
<link rel="stylesheet" href="/legacy/${CSS_HEAD[0]}.css?ver=21">
<style>.dtlx-login-help{margin:16px 0 0;text-align:center;font-size:14px;color:#475569;line-height:1.6}.dtlx-login-help a{color:#0d2b6b;font-weight:700}.dtlx-login-ok{background:#e6f5ec;color:#116a39;padding:10px 14px;border-radius:8px;font-size:14px;margin-bottom:16px}</style>
</head>
<body class="dtlx-qldt-body">
<div class="dtlx-qldt-login-wrap">
<div class="dtlx-qldt-login-card">
<img class="dtlx-qldt-login-logo" src="/legacy/icons/logo-source.png" alt="" width="72" height="72">
<h1 class="dtlx-qldt-login-title">Quên mật khẩu</h1>
<p class="dtlx-qldt-login-subtitle">${step === 1 ? 'Nhập tên đăng nhập và số điện thoại của học viên, chúng tôi gửi mã xác nhận.' : 'Nhập mã vừa nhận và đặt mật khẩu mới.'}</p>
${error ? `<div class="dtlx-qldt-login-error" role="alert">${esc(error)}</div>` : ''}${ok ? `<div class="dtlx-login-ok" role="status">${esc(ok)}</div>` : ''}
${form}
<p class="dtlx-login-help"><a href="${esc(url('dang-nhap'))}">← Quay lại đăng nhập</a></p>
</div>
</div>
</body>
</html>
`;
}

export async function forgotGet(c: Ctx): Promise<Response> {
  if (c.me) return redirect(c, url('dashboard'));
  const existing = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(existing) ? existing : newToken();
  const step = c.q.get('buoc') === '2' ? 2 : 1, good = c.q.get('type') !== 'error', m = c.q.get('msg') ?? '';
  return html(forgotPage(c, step, c.q.get('u') ?? '', token, good ? '' : m, good ? m : ''), token === existing ? [] : [cookieHeader(token)]);
}

export async function forgotPost(c: Ctx, form: FormData): Promise<Response> {
  if (c.me) return redirect(c, url('dashboard'));
  const mine = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(mine) ? mine : newToken();
  const back = (step: 1 | 2, u: string, msg: string) => html(forgotPage(c, step, u, token, msg), token === mine ? [] : [cookieHeader(token)]);
  const username = String(form.get('username') ?? '').trim();
  if (!mine || mine !== String(form.get('dtlx_qldt_csrf') ?? '')) return back(1, '', 'Trang đã mở quá lâu. Hãy nhập lại thông tin rồi bấm gửi.');
  if (form.get('buoc') === 'doi') {
    const pw = String(form.get('password') ?? '');
    if (pw !== String(form.get('password2') ?? '')) return back(2, username, 'Hai ô mật khẩu mới chưa giống nhau.');
    const r = await callApi(c.cookie, '/auth/reset', { ip: clientIp(c.req), body: { username, code: String(form.get('code') ?? ''), password: pw } });
    return r.status === 200 ? redirect(c, url('dang-nhap', { msg: r.data?.message || 'Đã đặt lại mật khẩu.', type: 'success' })) : back(2, username, r.data?.message || 'Không đặt lại được mật khẩu. Hãy thử lại.');
  }
  const r = await callApi(c.cookie, '/auth/forgot', { ip: clientIp(c.req), body: { username, phone: String(form.get('phone') ?? '') } });
  if (r.status !== 200) return back(1, username, r.data?.message || 'Không gửi được mã. Hãy thử lại.');
  return redirect(c, url('quen-mat-khau', { buoc: 2, u: username, msg: r.data?.message || 'Đã gửi mã xác nhận.', type: 'success' }));
}
