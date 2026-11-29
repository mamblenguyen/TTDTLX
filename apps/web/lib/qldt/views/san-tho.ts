/** Sân thô (tự chọn) cho học viên: chọn có học hay không, xem tiến độ, đặt giờ (ghép buổi nhóm 2–3 học viên). */
import { BTN_BUTTON, BTN_BUTTON_PRIMARY } from '../btn-classes';
import { dmy, esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { Ctx } from '../session';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy thử lại.';
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;

/** Thẻ nhỏ trên Tổng quan của học viên (rỗng nếu khóa học không có sân thô). */
export function sanThoCard(d: any): string {
  if (!d?.available) return '';
  const status = d.want === 'yes' ? `Bạn đã đăng ký học sân thô · ${esc(d.text.replace('Sân thô (tự chọn): ', ''))}${d.next ? `<br>Buổi tiếp theo: <strong>${esc(dmy(d.next.slice(0, 10)))} lúc ${esc(d.next.slice(11))}</strong>` : ''}`
    : d.want === 'no' ? 'Bạn đã chọn không học sân thô.' : 'Học thêm sân thô (tự chọn) để làm quen xe trước khi học sa hình và đường trường.';
  return `<div class="dtlx-qldt-card"><h2>Sân thô (tự chọn)</h2><p>${status}</p><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('san-tho'))}">${d.want === 'yes' ? 'Xem / đặt giờ sân thô' : 'Xem chi tiết'}</a></div>`;
}

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/practice-me');
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const d = r.data;
    let h = layoutStart(c, 'san-tho', 'Sân thô') + flash(c) + '<div class="dtlx-qldt-card"><h2>Sân thô (tự chọn)</h2>';
    if (!d.available) return h + '<p>Khóa học của bạn không có nội dung sân thô.</p></div>' + layoutEnd();
    h += `<p>Sân thô là phần <strong>làm quen xe trên sân</strong> trước khi học sa hình và đường trường. Không bắt buộc. Mỗi buổi khoảng ${String(Math.round(d.duration / 15) / 4).replace('.', ',')} giờ, học chung tối đa ${d.maxPerSession} học viên với một thầy.</p>`;
    h += `<p><strong>${esc(d.text)}</strong>${d.upcoming ? ` · đã xếp ${d.upcoming} buổi sắp tới${d.next ? ` (gần nhất ${esc(dmy(d.next.slice(0, 10)))} lúc ${esc(d.next.slice(11))})` : ''}` : ''}</p>`;
    const btn = (want: string, label: string, primary: boolean) => `<form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="want" value="${want}"><button class="dtlx-qldt-btn ${primary ? 'dtlx-qldt-btn-primary ' + BTN_BUTTON_PRIMARY : BTN_BUTTON}"${d.want === want ? ' disabled' : ''}>${d.want === want ? '✓ ' : ''}${label}</button></form>`;
    h += `<div class="dtlx-qldt-form-actions">${btn('yes', 'Tôi muốn học sân thô', true)} ${btn('no', 'Không học', false)}</div>`;
    if (d.want === 'yes' && !d.info.complete) h += `<p class="description">Đặt giờ: vào <a href="${esc(url('lich-ca-nhan'))}">Lịch học của tôi</a> → chọn nội dung <strong>Thực hành sân thô</strong> và giờ còn trống (có thể ghép vào buổi đang còn chỗ). Hoặc chờ trung tâm liên hệ xếp lịch cho bạn.</p>`;
    return h + '</div>' + layoutEnd();
  },
  async post(c, form) {
    const r = await api<any>(c, '/practice-me/san-tho', { body: { want: String(form.get('want') ?? '') } });
    return redirect(url('san-tho', r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
  },
};
