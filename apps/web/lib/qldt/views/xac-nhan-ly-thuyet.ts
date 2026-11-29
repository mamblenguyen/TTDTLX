/** Trang xác nhận tham gia buổi lý thuyết bằng link riêng (gửi qua Zalo): không cần đăng nhập. Mã trong link quyết định học viên nào. */
import { L } from './login-ui';
import { assetUrl } from '../assets';
import { dmy, esc, url } from '../html';
import { Ctx, api } from '../session';

const page = (c: Ctx, body: string) => new Response(`<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<link rel="icon" type="image/png" sizes="192x192" href="/legacy/icons/icon-192.png">
<meta name="theme-color" content="#0d2b6b">
<title>Xác nhận tham gia buổi học — ${esc(c.siteName)}</title>
<link rel="stylesheet" href="${assetUrl('/legacy/tw-lite.css')}">
</head>
<body class="dtlx-qldt-body">
<div class="${L.wrap}"><div class="${L.card}">
<img class="${L.logo}" src="/legacy/icons/logo-source.png" alt="" width="84" height="84">
<h1 class="${L.title}">${esc(c.siteName)}</h1>
${body}
</div></div>
</body>
</html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];
const token = (c: Ctx) => String(c.q.get('t') ?? '').slice(0, 60);
const err = (c: Ctx, msg: string) => page(c, `<div class="${L.error}" role="alert">${esc(msg)}</div><p class="${L.subtitle}">Nếu cần hỗ trợ, vui lòng liên hệ trung tâm.</p>`);

export async function get(c: Ctx): Promise<Response> {
  const t = token(c), ok = c.q.get('type') === 'success' ? c.q.get('msg') ?? '' : '', bad = c.q.get('type') === 'error' ? c.q.get('msg') ?? '' : '';
  const r = await api<any>(c, `/theory/c/${encodeURIComponent(t)}`);
  if (r.status >= 400) return err(c, r.data?.message || 'Liên kết không hợp lệ hoặc đã hết hạn.');
  const d = r.data as { name: string; state: 'none' | 'open' | 'confirmed'; session: any };
  const s = d.session;
  let h = `<p class="${L.subtitle}">Xin chào <strong>${esc(d.name)}</strong></p>${ok ? `<div class="${L.ok}" role="status">${esc(ok)}</div>` : ''}${bad ? `<div class="${L.error}" role="alert">${esc(bad)}</div>` : ''}`;
  if (!s) return page(c, h + '<p>Hiện bạn không có buổi lý thuyết nào sắp diễn ra.</p>');
  h += `<div class="dtlx-qldt-card !text-left ![margin:14px_0]"><p><strong>${esc(wd(s.date))} ${esc(dmy(s.date))}</strong><br>${esc(s.start)} – ${esc(s.end)} · ${esc(s.modeLabel)}</p>`
    + (s.joinUrl ? `<p><a target="_blank" rel="noopener" href="${esc(s.joinUrl)}">Vào lớp học online</a>${s.passcode ? `<br><small>Mật khẩu: ${esc(s.passcode)}</small>` : ''}</p>` : '')
    + (s.place ? `<p>Địa điểm: ${esc(s.place)}</p>` : '') + '</div>';
  if (d.state === 'confirmed') h += `<div class="${L.ok}" role="status">Bạn đã xác nhận tham gia buổi học này. Chúc bạn học tốt!</div>`;
  else if (d.state === 'open') h += `<form method="post" action="${esc(url('xac-nhan-ly-thuyet', { t }))}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" style="width:100%;padding:14px;font-size:17px">Xác nhận tham gia</button></form>`;
  return page(c, h);
}

export async function post(c: Ctx): Promise<Response> {
  const t = token(c);
  const r = await api<any>(c, `/theory/c/${encodeURIComponent(t)}`, { method: 'POST', body: {} });
  const back = (type: 'success' | 'error', msg: string) => new Response(null, { status: 303, headers: { location: url('xac-nhan-ly-thuyet', { t, type, msg }), 'cache-control': 'no-store' } });
  return r.status < 400 ? back('success', r.data?.message || 'Đã xác nhận tham gia.') : back('error', r.data?.message || 'Chưa xác nhận được. Vui lòng thử lại.');
}
