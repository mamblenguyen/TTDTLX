/** Điểm danh buổi học (lich-nghiep-vu?session_id=) – port của attendance-ui.php. Phần duyệt đơn nằm ở duyet-don.ts. */
import { dmy, esc, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizField } from './biz';
import type { View } from '../router';
import { inbox, inboxPost } from './duyet-don';

const SLUG = 'lich-nghiep-vu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const ATT_CSS = '';   // CSS đã nằm trong tw.css

const photoLinks = (m: any) => (m.photos as any[]).map((p, i) => `<a href="${esc(url('tep-ho-so', { id: p.id }))}" target="_blank" rel="noopener"><img src="${esc(url('tep-ho-so', { id: p.id, inline: 1 }))}" alt="Ảnh phiên chạy ${i + 1} của ${esc(m.name)}" loading="lazy"></a>`).join('');
/** Báo cáo chạy DAT: giờ chạy tối + ảnh phiên chạy (nhiều ảnh) của từng học viên. */
function datBlock(m: any, vang: boolean, editable: boolean, maxPhotos: number): string {
  const has = (m.photos as any[]).length > 0;
  let h = `<div class="[grid-column:1_/_-1] grid [grid-template-columns:minmax(200px,_280px)_minmax(0,_1fr)] [gap:10px_14px] pl-[44px] max-[900px]:[padding-left:0] max-[900px]:[grid-template-columns:minmax(0,_1fr)] mt-[4px]"><label class="at-f"><span>Giờ chạy tối</span><input type="number" inputmode="decimal" min="0" step="any" name="night[${m.id}]" value="${esc(String(m.night ?? ''))}" placeholder="0"${vang ? ' disabled' : ''} aria-label="Giờ chạy tối của ${esc(m.name)}"></label>`;
  h += `<div class="at-f at-photos"><span>Ảnh phiên chạy DAT <b aria-hidden="true">*</b></span>`;
  if (has) h += `<div class="at-thumbs">${photoLinks(m)}</div>`;
  if (editable) h += `<input type="file" name="photos[${m.id}]" accept="image/jpeg,image/png,image/webp" multiple${vang || has ? '' : ' required'}${vang ? ' disabled' : ''} aria-label="Ảnh phiên chạy DAT của ${esc(m.name)}"><small>Chụp màn hình thiết bị giám sát (thời gian phiên, quãng đường phiên). Chọn được nhiều ảnh, tối đa ${maxPhotos}.</small>`;
  else if (!has) h += '<small>Chưa có ảnh.</small>';
  return h + '</div><p class="description ![grid-column:1/-1] !m-0">Giờ thực học theo phiên chạy thực tế, tối đa 8 giờ; dạy lố giờ đã xếp vẫn lưu được. Nếu phần lố đè lên buổi khác, người sắp lịch sẽ được báo.</p></div>';
}

async function screen(c: Ctx, sid: number): Promise<string | Response> {
  const r = await api<any>(c, `/attendance/session/${sid}`);
  let h = layoutStart(c, SLUG, 'Điểm danh buổi học', { extraHead: ATT_CSS }) + flash(c);
  if (r.status >= 400) return h + `<p role="alert">${esc(r.data?.message || 'Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.')}</p>` + layoutEnd();
  const d = r.data, practice = d.type === 'Thực hành', members = d.members as any[];
  const chips = [d.date ? dmy(d.date) : '', d.start && d.end ? `${d.start}–${d.end}` : '', d.type, d.teacher ? 'GV ' + d.teacher : ''].filter(Boolean).map((x) => `<span class="bg-[#eef1f7] text-[#3d4a63] rounded-[999px] [padding:2px_10px] text-[13px] font-semibold">${esc(x)}</span>`).join('');
  h += `<section class="at-head"><div><h2>${esc(d.title || 'Buổi học')}</h2><div class="flex flex-wrap gap-[6px]">${chips}</div></div><div class="at-count" data-at-count aria-live="polite"></div></section>`;
  if (!d.validTime) h += '<p class="at-note bad" role="alert">Buổi thiếu ngày hoặc giờ hợp lệ. Cần quản lý kiểm tra lịch trước khi điểm danh.</p>';
  else if (!d.ended) h += `<p class="at-note warn" role="status">Buổi chưa kết thúc${d.end ? ` (${esc(d.end)})` : ''}. Bạn chỉ xem được danh sách; điểm danh sau giờ kết thúc.</p>`;
  else if (!d.editable) h += '<p class="at-note" role="status">Đã ghi nhận điểm danh. Liên hệ quản trị viên nếu cần điều chỉnh.</p>';
  else if (d.has) h += '<p class="at-note warn" role="status">Buổi này đã có điểm danh. Mọi thay đổi cần ghi lý do.</p>';
  if (!members.length) return h + '<p class="at-note">Không có học viên đủ điều kiện trong danh sách buổi này.</p>' + layoutEnd();
  const resultOpts = (d.resultOptions as [string, string][]);
  const rowHtml = (m: any) => {
    const vang = m.status === 'vang', initial = ([...(String(m.name).trim().split(/\s+/).pop() ?? '')][0] ?? '?').toUpperCase();
    const step = (kind: 'hours' | 'kms', label: string, unit: string, val: any, max: string) => `<div class="at-cell" data-label="${esc(label)}"><div class="at-step"><button type="button" data-step="-1" aria-label="Giảm ${esc(unit)}">−</button><input type="number" inputmode="decimal" min="0" step="any"${max} name="${kind}[${m.id}]" value="${esc(String(val ?? ''))}" data-kind="${kind}" aria-label="${esc(label)} của ${esc(m.name)}"${vang ? ' readonly' : ''}><button type="button" data-step="1" aria-label="Tăng ${esc(unit)}">+</button><span class="text-[#667085] text-[13px] max-[400px]:hidden">${esc(unit)}</span></div></div>`;
    return `<div class="at-row${vang ? ' is-absent' : ''}" role="row" data-id="${m.id}"><div class="flex items-center gap-[10px] [min-width:0] max-[900px]:[grid-column:1_/_-1]"><span class="at-ava" aria-hidden="true">${esc(initial)}</span><span class="at-name">${esc(m.name)}</span></div>`
      + `<div class="at-cell" data-label="Có mặt / Vắng"><div class="inline-flex w-full max-w-[220px] [border:1px_solid_#cbd5e1] rounded-[10px] overflow-hidden bg-[#fff] max-[900px]:[max-width:none]" role="radiogroup" aria-label="Điểm danh ${esc(m.name)}"><label class="at-opt in"><input type="radio" name="attendance[${m.id}]" value="co_mat"${vang ? '' : ' checked'}><span>Có mặt</span></label><label class="at-opt out"><input type="radio" name="attendance[${m.id}]" value="vang"${vang ? ' checked' : ''}><span>Vắng</span></label></div></div>`
      + step('hours', 'Giờ thực học', 'giờ', m.hours, (d.dat ? d.maxHours : d.duration) > 0 ? ` max="${d.dat ? d.maxHours : d.duration}"` : '')
      + (practice ? step('kms', 'Km thực hành', 'km', m.km, '') : '')
      + (d.individual ? `<div class="[grid-column:1_/_-1] grid [grid-template-columns:minmax(200px,_280px)_minmax(0,_1fr)] [gap:10px_14px] pl-[44px] max-[900px]:[padding-left:0] max-[900px]:[grid-template-columns:minmax(0,_1fr)]"><label class="at-f"><span>Kết quả thực hành <b aria-hidden="true">*</b></span><select name="ket_qua[${m.id}]" data-no-search${vang ? ' disabled' : ' required'}><option value="">— Chọn kết quả —</option>${resultOpts.map(([k, l]) => `<option value="${k}"${m.result === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label><label class="at-f">Nhận xét<input name="nhan_xet[${m.id}]" maxlength="300" value="${esc(m.note)}" placeholder="Nhận xét ngắn (không bắt buộc)"${vang ? ' disabled' : ''}></label></div>` : '')
      + (d.dat ? datBlock(m, vang, !!d.editable, d.maxPhotos) : '')
      + '</div>';
  };
  h += `<form method="post" action="${esc(url(SLUG, { session_id: sid }))}" class="dtlx-qldt-form at-form" data-duration="${esc(String(d.dat ? d.maxHours : d.duration || 0))}" data-planned="${esc(String(d.duration || 0))}" data-practice="${practice ? 1 : 0}" data-individual="${d.individual ? 1 : 0}" data-dat="${d.dat ? 1 : 0}"${d.dat ? ' enctype="multipart/form-data"' : ''}>${d.dat ? '<input type="hidden" name="is_dat" value="1">' : ''}<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="attendance"><input type="hidden" name="session_id" value="${sid}"><input type="hidden" name="roster_revision" value="${esc(d.rosterRevision)}"><input type="hidden" name="revision" value="${esc(d.revision)}"><fieldset class="![border:0] !p-0 !m-0 ![min-width:0]" ${d.editable ? '' : 'disabled'}>`
    + (d.editable && members.length > 1 ? '<div class="[margin:0_0_10px]"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-at-all>Đặt tất cả có mặt</button></div>' : '')
    + `<div class="at-list${practice ? ' with-km' : ''}" role="table" aria-label="Danh sách học viên"><div class="at-row at-headrow" role="row"><span>Học viên</span><span>Có mặt / Vắng</span><span>Giờ thực học</span>${practice ? '<span>Km thực hành</span>' : ''}</div>${members.map(rowHtml).join('')}</div>`
    + `<div class="[margin:14px_0_0]">${bizField('reason', { label: d.has ? 'Lý do điều chỉnh' : 'Ghi chú (không bắt buộc)', type: 'textarea', required: d.has })}</div>`
    + (d.editable ? `<div class="at-bar"><div class="at-total" data-at-total aria-live="polite"></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">${d.has ? 'Lưu điều chỉnh có lý do' : 'Lưu điểm danh'}</button></div>` : '')
    + '</fieldset></form>';
  if (d.dat && !d.editable && d.canAddPhotos) {   // đã điểm danh: giáo viên vẫn bổ sung được ảnh phiên chạy (không đổi giờ/km)
    h += '<section class="mt-[18px]"><h3>Bổ sung ảnh phiên chạy</h3>' + members.filter((m) => m.status !== 'vang').map((m) => `<form method="post" class="at-addphoto" enctype="multipart/form-data" action="${esc(url(SLUG, { session_id: sid }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="business_action" value="dat_photos"><input type="hidden" name="session_id" value="${sid}"><input type="hidden" name="student_id" value="${m.id}"><span class="at-name">${esc(m.name)}</span><input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required aria-label="Thêm ảnh cho ${esc(m.name)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Thêm ảnh</button></form>`).join('') + '</section>';
  }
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
    if (act === 'dat_photos') {   // bổ sung ảnh phiên chạy DAT sau khi đã điểm danh
      const fd = new FormData(), sid = String(form.get('session_id') ?? '');
      fd.append('session_id', sid); fd.append('student_id', String(form.get('student_id') ?? ''));
      for (const [k, v] of form.entries()) if (typeof v !== 'string' && k === 'photos' && v.size > 0) fd.append('photos', v, v.name);
      const r = await apiForm<any>(c, '/attendance/photos', fd);
      return redirect(url(SLUG, { session_id: sid, msg: r.status < 400 ? r.data?.message || 'Đã tải ảnh.' : r.data?.message || 'Chưa tải được ảnh. Hãy kiểm tra lại tệp (ảnh JPEG, PNG, WebP, tối đa 15 MB mỗi ảnh).', type: r.status < 400 ? 'success' : 'error' }));
    }
    if (act !== 'attendance') return inboxPost(c, form);
    const sid = String(form.get('session_id') ?? '');
    if (form.get('is_dat') === '1') {   // buổi chạy DAT: gửi nguyên biểu mẫu (kèm ảnh) lên API
      const fd = new FormData();
      for (const [k, v] of form.entries()) {
        if (k === 'dtlx_qldt_csrf' || k === 'is_dat') continue;
        if (typeof v === 'string') fd.append(k, v); else if (v.size > 0) fd.append(k, v, v.name);
      }
      const r = await apiForm<any>(c, '/attendance/save', fd);
      return redirect(url(SLUG, r.status < 400 ? { session_id: sid, msg: 'Đã lưu báo cáo chạy DAT.', type: 'success' } : { session_id: sid, msg: r.data?.message || 'Chưa lưu được. Hãy kiểm tra giờ, km và ảnh rồi thử lại.', type: 'error' }));
    }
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
