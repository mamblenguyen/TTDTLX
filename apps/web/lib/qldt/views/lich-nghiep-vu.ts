/** Điểm danh buổi học (lich-nghiep-vu?session_id=) – port của attendance-ui.php. Phần duyệt đơn nằm ở duyet-don.ts. */
import { dmy, esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizField } from './biz';
import type { View } from '../router';
import { inbox, inboxPost } from './duyet-don';

const SLUG = 'lich-nghiep-vu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const ATT_CSS = '<link rel="stylesheet" href="/legacy/qldt-att.css?ver=1">';

async function screen(c: Ctx, sid: number): Promise<string | Response> {
  const r = await api<any>(c, `/attendance/session/${sid}`);
  let h = layoutStart(c, SLUG, 'Điểm danh buổi học', { extraHead: ATT_CSS }) + flash(c);
  if (r.status >= 400) return h + `<p role="alert">${esc(r.data?.message || 'Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.')}</p>` + layoutEnd();
  const d = r.data, practice = d.type === 'Thực hành', members = d.members as any[];
  const chips = [d.date ? dmy(d.date) : '', d.start && d.end ? `${d.start}–${d.end}` : '', d.type, d.teacher ? 'GV ' + d.teacher : ''].filter(Boolean).map((x) => `<span class="at-chip">${esc(x)}</span>`).join('');
  h += `<section class="at-head"><div><h2>${esc(d.title || 'Buổi học')}</h2><div class="at-chips">${chips}</div></div><div class="at-count" data-at-count aria-live="polite"></div></section>`;
  if (!d.validTime) h += '<p class="at-note bad" role="alert">Buổi thiếu ngày hoặc giờ hợp lệ. Cần quản lý kiểm tra lịch trước khi điểm danh.</p>';
  else if (!d.ended) h += `<p class="at-note warn" role="status">Buổi chưa kết thúc${d.end ? ` (${esc(d.end)})` : ''}. Bạn chỉ xem được danh sách; điểm danh sau giờ kết thúc.</p>`;
  else if (!d.editable) h += '<p class="at-note" role="status">Đã ghi nhận điểm danh. Liên hệ quản trị viên nếu cần điều chỉnh.</p>';
  else if (d.has) h += '<p class="at-note warn" role="status">Buổi này đã có điểm danh. Mọi thay đổi cần ghi lý do.</p>';
  if (!members.length) return h + '<p class="at-note">Không có học viên đủ điều kiện trong danh sách buổi này.</p>' + layoutEnd();
  const resultOpts = (d.resultOptions as [string, string][]);
  const rowHtml = (m: any) => {
    const vang = m.status === 'vang', initial = ([...(String(m.name).trim().split(/\s+/).pop() ?? '')][0] ?? '?').toUpperCase();
    const step = (kind: 'hours' | 'kms', label: string, unit: string, val: any, max: string) => `<div class="at-cell" data-label="${esc(label)}"><div class="at-step"><button type="button" data-step="-1" aria-label="Giảm ${esc(unit)}">−</button><input type="number" inputmode="decimal" min="0" step="any"${max} name="${kind}[${m.id}]" value="${esc(String(val ?? ''))}" data-kind="${kind}" aria-label="${esc(label)} của ${esc(m.name)}"${vang ? ' readonly' : ''}><button type="button" data-step="1" aria-label="Tăng ${esc(unit)}">+</button><span class="at-unit">${esc(unit)}</span></div></div>`;
    return `<div class="at-row${vang ? ' is-absent' : ''}" role="row" data-id="${m.id}"><div class="at-who"><span class="at-ava" aria-hidden="true">${esc(initial)}</span><span class="at-name">${esc(m.name)}</span></div>`
      + `<div class="at-cell" data-label="Có mặt / Vắng"><div class="at-seg" role="radiogroup" aria-label="Điểm danh ${esc(m.name)}"><label class="at-opt in"><input type="radio" name="attendance[${m.id}]" value="co_mat"${vang ? '' : ' checked'}><span>Có mặt</span></label><label class="at-opt out"><input type="radio" name="attendance[${m.id}]" value="vang"${vang ? ' checked' : ''}><span>Vắng</span></label></div></div>`
      + step('hours', 'Giờ thực học', 'giờ', m.hours, d.duration > 0 ? ` max="${d.duration}"` : '')
      + (practice ? step('kms', 'Km thực hành', 'km', m.km, '') : '')
      + (d.individual ? `<div class="at-extra"><label class="at-f"><span>Kết quả thực hành <b aria-hidden="true">*</b></span><select name="ket_qua[${m.id}]" data-no-search${vang ? ' disabled' : ' required'}><option value="">— Chọn kết quả —</option>${resultOpts.map(([k, l]) => `<option value="${k}"${m.result === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label><label class="at-f">Nhận xét<input name="nhan_xet[${m.id}]" maxlength="300" value="${esc(m.note)}" placeholder="Nhận xét ngắn (không bắt buộc)"${vang ? ' disabled' : ''}></label></div>` : '')
      + '</div>';
  };
  h += `<form method="post" action="${esc(url(SLUG, { session_id: sid }))}" class="dtlx-qldt-form at-form" data-duration="${esc(String(d.duration || 0))}" data-practice="${practice ? 1 : 0}" data-individual="${d.individual ? 1 : 0}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="attendance"><input type="hidden" name="session_id" value="${sid}"><input type="hidden" name="roster_revision" value="${esc(d.rosterRevision)}"><input type="hidden" name="revision" value="${esc(d.revision)}"><fieldset ${d.editable ? '' : 'disabled'} style="border:0;padding:0;margin:0;min-width:0">`
    + (d.editable && members.length > 1 ? '<div class="at-tools"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-at-all>Đặt tất cả có mặt</button></div>' : '')
    + `<div class="at-list${practice ? ' with-km' : ''}" role="table" aria-label="Danh sách học viên"><div class="at-row at-headrow" role="row"><span>Học viên</span><span>Có mặt / Vắng</span><span>Giờ thực học</span>${practice ? '<span>Km thực hành</span>' : ''}</div>${members.map(rowHtml).join('')}</div>`
    + `<div class="at-reason">${bizField('reason', { label: d.has ? 'Lý do điều chỉnh' : 'Ghi chú (không bắt buộc)', type: 'textarea', required: d.has })}</div>`
    + (d.editable ? `<div class="at-bar"><div class="at-total" data-at-total aria-live="polite"></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">${d.has ? 'Lưu điều chỉnh có lý do' : 'Lưu điểm danh'}</button></div>` : '')
    + '</fieldset></form>';
  return h + layoutEnd(['qldt-attendance']);
}

export const view: View = {
  async get(c) {
    const sid = parseInt(c.q.get('session_id') ?? '0', 10) || 0;
    if (sid) return screen(c, sid);
    return inbox(c);
  },
  async post(c, form) {
    const act = String(form.get('business_action') ?? '');
    if (act !== 'attendance') return inboxPost(c, form);
    const sid = String(form.get('session_id') ?? '');
    const body: Record<string, any> = { attendance: {}, hours: {}, kms: {}, ket_qua: {}, nhan_xet: {} };
    for (const [k, v] of form.entries()) {
      if (typeof v !== 'string' || k === 'dtlx_qldt_csrf') continue;
      const m = /^(attendance|hours|kms|ket_qua|nhan_xet)\[(\d+)\]$/.exec(k);
      if (m) body[m[1]][m[2]] = v; else body[k] = v;
    }
    const r = await api<any>(c, '/attendance/save', { body });
    return redirect(url(SLUG, r.status < 400 ? { session_id: sid, msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { session_id: sid, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
