/** Thông báo và cảnh báo – port của views/thong-bao.php. */
import { esc, url } from '../html';
import { api, isAdmin, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { Ctx } from '../session';
import type { View } from '../router';

const SLUG = 'thong-bao';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const TYPES: Record<string, string> = { expiry: 'Giấy tờ sắp hết hạn', absence: 'Vắng học', request: 'Đơn trực tuyến', feedback: 'Nhận xét giáo viên', payment: 'Xác nhận thanh toán', reminder: 'Nhắc lịch học', debt: 'Nhắc học phí', schedule: 'Lịch học', installment: 'Hạn đóng học phí', leave: 'Lịch nghỉ', attendance: 'Điểm danh', theory_approval: 'Duyệt lịch lý thuyết', practice_ready: 'Chờ xếp thực hành' };
const CHANNEL: Record<string, string> = { push: 'Thông báo đẩy', zalo: 'Zalo OA', zalo_manual: 'Báo tay qua Zalo' };
const STATUS: Record<string, [string, string]> = { sent: ['Đã gửi', 'green'], failed: ['Lỗi', 'red'], no_subscription: ['Chưa bật app', 'gray'], queued: ['Chờ báo tay', 'blue'] };
const translate = (t: string) => String(t ?? '').replace(/approved/gi, 'đã duyệt').replace(/rejected/gi, 'đã từ chối').replace(/pending/gi, 'đang chờ').replace(/unread/gi, 'chưa đọc').replace(/\bread\b/gi, 'đã đọc');
const dmyHm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;

/** Tình trạng gửi ra Push / Zalo: văn phòng thấy tin nào chưa tới, lỗi, hoặc chưa được mở. */
async function deliveryCard(c: Ctx): Promise<string> {
  const status = c.q.get('tt') ?? '', channel = c.q.get('kenh') ?? '';
  const r = await api<any>(c, '/notify-deliveries', { query: { status: status || undefined, channel: channel || undefined } });
  if (r.status >= 400) return '';   // không có quyền xem tình trạng gửi
  const d = r.data, num = (ch: string, st: string) => (d.summary as any[]).filter((x) => x.channel === ch && (!st || x.status === st)).reduce((a, x) => a + x.count, 0);
  const chip = (label: string, n: number, tone: string) => `<span class="dtlx-qldt-badge dtlx-qldt-badge-${tone}" style="margin:2px 6px 2px 0;display:inline-block">${esc(label)}: ${n}</span>`;
  let h = `<div class="dtlx-qldt-card" id="tinh-trang-gui"><h2>Tình trạng gửi thông báo</h2><p class="description">Mỗi lần hệ thống chuyển tin ra thông báo đẩy hoặc Zalo đều được ghi lại, để biết tin nào chưa tới học viên hoặc chưa được mở.</p>`
    + chip('Đẩy đã gửi', num('push', 'sent'), 'green') + chip('Chưa bật app', num('push', 'no_subscription'), 'gray') + chip('Đẩy lỗi', num('push', 'failed'), 'red')
    + chip('Zalo đã gửi', num('zalo', 'sent'), 'green') + chip('Zalo lỗi', num('zalo', 'failed'), 'red') + chip('Chờ báo tay', num('zalo_manual', 'queued'), 'blue');
  const sel = (name: string, cur: string, opts: [string, string][]) => `<select name="${name}" onchange="this.form.submit()" aria-label="${esc(name)}"><option value="">Tất cả</option>${opts.map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  h += `<form method="get" class="dtlx-qldt-inline-filter ![margin:10px_0]"><label>Kênh ${sel('kenh', channel, Object.entries(CHANNEL))}</label> <label>Trạng thái ${sel('tt', status, Object.entries(STATUS).map(([k, v]) => [k, v[0]] as [string, string]))}</label></form>`;
  h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Thời điểm</th><th>Người nhận</th><th>Tin</th><th>Kênh</th><th>Kết quả</th><th>Đã mở</th></tr></thead><tbody>${
    (d.rows as any[]).map((x) => { const st = STATUS[x.status] ?? [x.status, 'gray']; return `<tr><td>${esc(x.at)}</td><td>${esc(x.name)}</td><td>${esc(x.title)}</td><td>${esc(CHANNEL[x.channel] ?? x.channel)}</td><td><span class="dtlx-qldt-badge dtlx-qldt-badge-${st[1]}">${esc(st[0])}</span>${x.error ? `<br><small>${esc(x.error)}</small>` : ''}</td><td>${x.readAt ? esc(x.readAt) : '—'}</td></tr>`; }).join('')
    || '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có lần gửi nào.</td></tr>'}</tbody></table></div></div>`;
  return h;
}

export const view: View = {
  async get(c) {
    const nonce = c.q.get('_wpnonce') ?? '';
    const read = parseInt(c.q.get('read') ?? '0', 10) || 0, del = parseInt(c.q.get('delete') ?? '0', 10) || 0;
    if (read && nonce === c.me!.csrf) { await api(c, `/notices/${read}/mark-read`, { method: 'POST', body: {} }); return redirect(url(SLUG, { msg: 'Đã đánh dấu thông báo là đã đọc.' })); }
    if (del && nonce === c.me!.csrf) { await api(c, `/notices/${del}`, { method: 'DELETE' }); return redirect(url(SLUG, { msg: 'Đã xóa thông báo.' })); }
    const r = await api<any[]>(c, '/notices');
    const rows = Array.isArray(r.data) ? r.data : [];
    let h = layoutStart(c, SLUG, 'Thông báo và cảnh báo') + flash(c);
    h += '<div class="dtlx-qldt-card dtlx-qldt-note">Hệ thống quét giấy tờ hết hạn mỗi ngày. Thông báo chưa đọc được ưu tiên ở đầu danh sách.</div><div class="grid gap-[12px]">';
    for (const n of rows) {
      const badge = ['expiry', 'debt', 'absence'].includes(n.type) ? 'dtlx-qldt-badge-red' : 'dtlx-qldt-badge-blue';
      h += `<article class="dtlx-qldt-notice ${n.read ? '' : 'is-unread'}"><div class="[min-width:0]"><span class="dtlx-qldt-badge ${badge}">${esc(TYPES[n.type] ?? 'Thông báo hệ thống')}</span><h3>${esc(translate(n.title))}</h3><p>${esc(translate(n.message))}</p><small>${esc(dmyHm(n.at))}</small></div><div class="flex items-center justify-end gap-[8px] flex-wrap [flex:0_0_auto] max-[560px]:w-full max-[560px]:justify-start">`;
      if (!n.read) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { read: n.id, _wpnonce: c.me!.csrf }))}">Đã đọc</a>`;
      h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Xóa thông báo này? Thao tác không thể hoàn tác." href="${esc(url(SLUG, { delete: n.id, _wpnonce: c.me!.csrf }))}">Xóa</a></div></article>`;
    }
    if (!rows.length) h += '<p class="dtlx-qldt-notice-empty">Chưa có thông báo.</p>';
    h += '</div>';
    if (isOffice(c.me) || isAdmin(c.me)) h += await deliveryCard(c);
    return h + layoutEnd();
  },
};
