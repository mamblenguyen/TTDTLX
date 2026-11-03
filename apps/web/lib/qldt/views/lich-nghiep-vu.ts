/** Điểm danh buổi học (lich-nghiep-vu?session_id=) – port của attendance-ui.php. Phần duyệt đơn nằm ở duyet-don.ts. */
import { esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizField } from './biz';
import type { View } from '../router';
import { inbox, inboxPost } from './duyet-don';

const SLUG = 'lich-nghiep-vu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const SCRIPT = `<script>(function(){var field=document.querySelector('[name="business_action"][value="attendance"]');if(!field)return;var form=field.closest('form');form.querySelectorAll('select[name^="attendance["]').forEach(function(select){var row=select.closest('tr'),inputs=row.querySelectorAll('input[type="number"]');function update(){inputs.forEach(function(input){if(select.value==='vang'){input.dataset.presentValue=input.value;input.value='';input.readOnly=true;}else{if(input.readOnly)input.value=input.dataset.presentValue||'';input.readOnly=false;}});}select.addEventListener('change',update);update();});})();</script>`;

async function screen(c: Ctx, sid: number): Promise<string | Response> {
  const r = await api<any>(c, `/attendance/session/${sid}`);
  let h = layoutStart(c, SLUG, 'Điểm danh buổi học') + flash(c);
  if (r.status >= 400) return h + `<p role="alert">${esc(r.data?.message || 'Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.')}</p>` + layoutEnd();
  const d = r.data;
  h += `<div class="dtlx-qldt-card"><h2>${esc(d.title)}</h2><p>${esc(d.info)}</p><p>Danh sách: ${d.memberCount} học viên. ${d.has ? 'Đã ghi điểm danh.' : 'Chưa ghi điểm danh.'}</p>`;
  if (!d.validTime) h += '<p role="alert">Buổi thiếu ngày hoặc giờ hợp lệ. Cần quản lý kiểm tra lịch trước khi điểm danh.</p>';
  else if (!d.ended) h += '<p role="status">Buổi chưa kết thúc. Bạn chỉ có thể xem danh sách; điểm danh sau giờ kết thúc.</p>';
  else if (!d.editable) h += '<p>Đã ghi nhận. Liên hệ quản trị viên nếu cần điều chỉnh.</p>';
  if (!d.members.length) return h + '<p>Không có học viên đủ điều kiện trong danh sách buổi này.</p></div>' + layoutEnd();
  h += `<form method="post" action="${esc(url(SLUG, { session_id: sid }))}" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="attendance"><input type="hidden" name="session_id" value="${sid}"><input type="hidden" name="roster_revision" value="${esc(d.rosterRevision)}"><input type="hidden" name="revision" value="${esc(d.revision)}"><fieldset ${d.editable ? '' : 'disabled'} style="border:0;padding:0;min-width:0"><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Có mặt / vắng</th><th>Giờ thực học</th><th>Km thực hành</th>${d.individual ? '<th>Kết quả thực hành</th><th>Nhận xét</th>' : ''}</tr></thead><tbody>`;
  for (const m of d.members as any[]) {
    h += `<tr><td>${esc(m.name)}</td><td>${bizField(`attendance[${m.id}]`, { label: 'Xác nhận', type: 'select', required: true, options: [['co_mat', 'Có mặt'], ['vang', 'Vắng']], value: m.status })}</td><td>${bizField(`hours[${m.id}]`, { label: 'Giờ', type: 'number', value: m.hours })}</td><td>${bizField(`kms[${m.id}]`, { label: 'Km', type: 'number', value: m.km })}`;
    if (d.individual) h += `</td><td><select name="ket_qua[${m.id}]"><option value="">— Chọn —</option>${(d.resultOptions as [string, string][]).map(([k, l]) => `<option value="${k}"${m.result === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></td><td><input name="nhan_xet[${m.id}]" maxlength="300" value="${esc(m.note)}" placeholder="Nhận xét ngắn">`;
    h += '</td></tr>';
  }
  h += `</tbody></table></div>${bizField('reason', { label: d.has ? 'Lý do điều chỉnh' : 'Ghi chú (không bắt buộc)', type: 'textarea', required: d.has })}${d.editable ? `<button class="dtlx-qldt-btn dtlx-qldt-btn-primary">${d.has ? 'Lưu điều chỉnh có lý do' : 'Duyệt điểm danh'}</button>` : ''}</fieldset></form></div>${SCRIPT}`;
  return h + layoutEnd();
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
    return redirect(url(SLUG, r.status < 400 ? { session_id: sid, msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { session_id: sid, msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
  },
};
