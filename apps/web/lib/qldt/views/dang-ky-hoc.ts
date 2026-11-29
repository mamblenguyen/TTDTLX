/** Biểu mẫu công khai để học viên tự đăng ký (không cần đăng nhập). Hồ sơ vào "Mới tiếp nhận"; văn phòng được báo ngay. */
import { esc } from '../html';
import { assetUrl } from '../assets';
import { L } from './login-ui';
import { Ctx, callApi, clientIp, newToken } from '../session';
import { LOGIN_CSRF_COOKIE } from './dang-nhap';

const LICENSES = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
const cookieHeader = (token: string) => `${LOGIN_CSRF_COOKIE}=${token}; Path=/admin; HttpOnly; SameSite=Lax`;
const readCookie = (c: Ctx, name: string) => (c.cookie.split(/;\s*/).find((x) => x.startsWith(name + '=')) ?? '').slice(name.length + 1);
const html = (body: string, setCookies: string[] = []) => { const h = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); for (const s of setCookies) h.append('set-cookie', s); return new Response(body, { headers: h }); };

function pageHtml(c: Ctx, csrf: string, v: { name?: string; phone?: string; license?: string; note?: string; branch?: string }, error = '', done = ''): string {
  const csrfField = `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">`;
  const form = done ? '' : `<form method="post" autocomplete="on">
<div class="dtlx-qldt-field"><label for="name">Họ và tên</label><input type="text" id="name" name="name" required maxlength="120" autocomplete="name" value="${esc(v.name ?? '')}" autofocus></div>
<div class="dtlx-qldt-field"><label for="phone">Số điện thoại (Zalo)</label><input type="tel" id="phone" name="phone" required inputmode="tel" autocomplete="tel" value="${esc(v.phone ?? '')}"></div>
<div class="dtlx-qldt-field"><label for="license">Hạng bằng muốn học</label><select id="license" name="license"><option value="">Chưa chọn / cần tư vấn</option>${LICENSES.map((l) => `<option value="${l}"${v.license === l ? ' selected' : ''}>Hạng ${l}</option>`).join('')}</select></div>
<div class="dtlx-qldt-field"><label for="note">Ghi chú (không bắt buộc)</label><textarea id="note" name="note" rows="2" maxlength="500">${esc(v.note ?? '')}</textarea></div>
<div style="position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden" aria-hidden="true"><label>Để trống<input type="text" name="hp" tabindex="-1" autocomplete="off"></label></div>
<input type="hidden" name="branch" value="${esc(v.branch ?? '')}">${csrfField}<button type="submit" class="${L.submit}">Gửi đăng ký</button></form>`;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0d2b6b">
<title>Đăng ký học lái xe — ${esc(c.siteName)}</title>
<link rel="icon" type="image/png" sizes="192x192" href="/legacy/icons/icon-192.png">
<link rel="stylesheet" href="${assetUrl('/legacy/tw-lite.css')}">
</head>
<body class="dtlx-qldt-body">
<div class="${L.wrap}">
<div class="${L.card}">
<img class="${L.logo}" src="/legacy/icons/logo-source.png" alt="" width="72" height="72">
<h1 class="${L.title}">Đăng ký học lái xe</h1>
<p class="${L.subtitle}">${esc(c.siteName)} — để lại thông tin, trung tâm sẽ liên hệ tư vấn cho bạn.</p>
${error ? `<div class="${L.error}" role="alert">${esc(error)}</div>` : ''}${done ? `<div class="${L.ok}" role="status">${esc(done)}</div>` : ''}
${form}
</div>
</div>
</body>
</html>
`;
}

export async function get(c: Ctx): Promise<Response> {
  const existing = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(existing) ? existing : newToken();
  const branch = /^\d{1,6}$/.test(c.q.get('cn') ?? '') ? c.q.get('cn')! : '';
  return html(pageHtml(c, token, { branch, license: LICENSES.includes(c.q.get('hang') ?? '') ? c.q.get('hang')! : '' }), token === existing ? [] : [cookieHeader(token)]);
}

export async function post(c: Ctx, form: FormData): Promise<Response> {
  const mine = readCookie(c, LOGIN_CSRF_COOKIE), token = /^[a-f0-9]{32}$/.test(mine) ? mine : newToken();
  const f = (k: string) => String(form.get(k) ?? ''), v = { name: f('name'), phone: f('phone'), license: f('license'), note: f('note'), branch: /^\d{1,6}$/.test(f('branch')) ? f('branch') : '' };
  const back = (msg: string) => html(pageHtml(c, token, v, msg), token === mine ? [] : [cookieHeader(token)]);
  if (!mine || mine !== f('dtlx_qldt_csrf')) return back('Trang đã mở quá lâu. Hãy bấm gửi lại.');
  const r = await callApi(c.cookie, '/public/register', { ip: clientIp(c.req), body: { name: v.name, phone: v.phone, license: v.license, note: v.note, hp: f('hp'), branch: v.branch } });
  if (r.status !== 200) return back(r.data?.message || 'Không gửi được đăng ký. Hãy thử lại hoặc gọi trực tiếp cho trung tâm.');
  return html(pageHtml(c, token, {}, '', r.data?.message || 'Đã nhận đăng ký.'), token === mine ? [] : [cookieHeader(token)]);
}


