/** Panel tự đặt / đổi giờ thực hành trên Lịch tuần của học viên – port của daotaolaixe_qldt_sb_render_panel. */
import { esc, url } from '../html';
import { Ctx, api } from '../session';

const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
const OFF: Record<string, string> = { full: 'đã xếp đủ', done: 'đã học đủ', locked: 'chưa đến lượt' };
const label = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`);
const slotLabel = (to: any, teacher: string, vehicle: string) => `${String(to.ngay).split('-').reverse().join('/')} · ${to.gio_bat_dau}–${to.gio_ket_thuc} · GV ${teacher} · Xe ${vehicle}`;

/** Trả về { cfg, html }: cfg dùng cho lịch chính (moves/selfbook), html là phần panel dưới lịch. */
export async function loadPanel(c: Ctx, endpoint: string) {
  const r = await api<any>(c, '/booking/panel');
  if (r.status >= 400) return null;
  const p = r.data, cfg = { ...p, csrf: c.me!.csrf, operation_token: '', endpoint };
  const items = Object.entries(p.items as Record<string, any>), open = items.filter(([, i]) => i.status === 'open');
  const days = Math.round((Date.parse(p.until) - Date.parse(p.today)) / 86400000);
  let h = '<section class="dtlx-sb" id="dtlx-sb">';
  h += '<dialog id="dtlx-sb-dialog" class="dtlx-sb-dialog" aria-labelledby="dtlx-sb-title"><div class="flex items-center justify-between [padding:14px_16px] [border-bottom:1px_solid_#e2e8f0] [&_h2]:[margin:0] [&_h2]:[font-size:18px] [&_h2]:[color:#0d2b6b]"><h2 id="dtlx-sb-title">Đăng ký giờ học thực hành</h2><button type="button" class="dtlx-sb-close min-w-[40px] min-h-[40px] [border:0] [background:transparent] [font-size:26px] [line-height:1] cursor-pointer" data-sb-close aria-label="Đóng">×</button></div><div class="[padding:14px_16px_16px] overflow-y-auto">';
  if (p.error) h += `<p class="dtlx-sb-note" role="status">${esc(p.error)}</p>`;
  else if (!items.length) h += '<p class="dtlx-sb-note" role="status">Chương trình học của bạn không có nội dung thực hành tự đặt giờ.</p>';
  else {
    h += '<p class="[color:#475569] [font-size:14px] [margin-top:0]">Chọn nội dung cần học và giờ còn trống. Đề nghị sẽ được giáo viên rồi quản lý duyệt; lịch chính thức chỉ có sau khi quản lý duyệt.</p><fieldset class="[border:0] [padding:0] mb-[12px] grid gap-[8px] [&_legend]:font-semibold [&_legend]:mb-[6px]"><legend>Nội dung muốn học</legend>';
    let first = true;
    for (const [cat, item] of items) {
      const ok = item.status === 'open';
      h += `<label class="${ok ? '' : ' is-off'} grid [grid-template-columns:auto_1fr] [column-gap:8px] [align-items:start] [border:1px_solid_#cbd5e1] [border-radius:8px] [padding:10px_12px] cursor-pointer [&_small]:[grid-column:2] [&_small]:[color:#475569] [&:has(input:checked)]:[border-color:#0d2b6b] [&:has(input:checked)]:[background:#eef3ff] [&.is-off]:[opacity:.55] [&.is-off]:[cursor:not-allowed]"><input type="radio" name="dtlx_sb_cat" value="${esc(cat)}"${ok ? '' : ' disabled'}${ok && first ? ' checked' : ''}> <strong>${esc(item.label)}</strong><small>${esc(item.note)}${ok ? '' : ' — ' + OFF[item.status]}</small></label>`;
      if (ok) first = false;
    }
    h += '</fieldset>';
    if (open.length) {
      h += `<div class="flex flex-wrap gap-[12px] items-center mb-[12px] [&_label]:flex [&_label]:flex-col [&_label]:gap-[4px] [&_label]:[font-size:14px]"><label>Ngày <input type="date" id="dtlx-sb-date" min="${esc(p.today)}" max="${esc(p.until)}"></label><label>Thời lượng <select id="dtlx-sb-duration">${(p.durations as number[]).map((m) => `<option value="${m}"${m === p.default_duration ? ' selected' : ''}>${label(m)}</option>`).join('')}</select></label></div><p class="[color:#475569] [font-size:14px] [margin-top:0]">Đặt trước giờ học ít nhất ${p.lead_hours} giờ, trong ${days} ngày tới.</p><div class="dtlx-sb-slots" id="dtlx-sb-slots" aria-live="polite"></div>`;
      h += '<form class="dtlx-sb-confirm" id="dtlx-sb-confirm" hidden><p id="dtlx-sb-summary"></p><label>Ghi chú cho giáo viên (không bắt buộc)<textarea name="reason" rows="2" maxlength="500"></textarea></label><div class=""><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Gửi đề nghị</button> <button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-sb-cancel">Chọn lại</button></div></form>';
    }
  }
  h += '<p class="dtlx-sb-status" id="dtlx-sb-status" role="status" aria-live="polite"></p></div></dialog>';
  const hasMoves = Object.keys(p.moves).length > 0;
  if (hasMoves) {
    h += `<dialog id="dtlx-sbm-dialog" class="dtlx-sb-dialog" aria-labelledby="dtlx-sbm-title"><div class="flex items-center justify-between [padding:14px_16px] [border-bottom:1px_solid_#e2e8f0] [&_h2]:[margin:0] [&_h2]:[font-size:18px] [&_h2]:[color:#0d2b6b]"><h2 id="dtlx-sbm-title">Đổi giờ học</h2><button type="button" class="dtlx-sb-close min-w-[40px] min-h-[40px] [border:0] [background:transparent] [font-size:26px] [line-height:1] cursor-pointer" data-sbm-close aria-label="Đóng">×</button></div><div class="[padding:14px_16px_16px] overflow-y-auto">`;
    h += `<p class="[color:#475569] [font-size:14px] [margin-top:0]">Buổi hiện tại: <strong id="dtlx-sbm-current"></strong></p><p class="[color:#475569] [font-size:14px] [margin-top:0]">Chọn ngày và giờ mới còn trống (giữ nguyên thời lượng buổi). Lịch cũ được giữ cho đến khi giáo viên rồi quản lý duyệt.</p>`;
    h += `<div class="flex flex-wrap gap-[12px] items-center mb-[12px] [&_label]:flex [&_label]:flex-col [&_label]:gap-[4px] [&_label]:[font-size:14px]"><label>Ngày mới <input type="date" id="dtlx-sbm-date" min="${esc(p.today)}" max="${esc(p.until)}"></label></div><div class="dtlx-sb-slots" id="dtlx-sbm-slots" aria-live="polite"></div>`;
    h += '<form class="dtlx-sb-confirm" id="dtlx-sbm-confirm" hidden><p id="dtlx-sbm-summary"></p><label>Lý do đổi (không bắt buộc)<textarea name="reason" rows="2" maxlength="500"></textarea></label><div class=""><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Gửi đề nghị đổi giờ</button> <button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-sbm-cancel">Chọn lại</button></div></form>';
    h += '<p class="dtlx-sb-status" id="dtlx-sbm-status" role="status" aria-live="polite"></p></div></dialog>';
  }
  const mine = p.mine as any[];
  h += `<details class="[margin:0] [border:1px_solid_#cbd5e1] [border-radius:10px] [background:#fff] [padding:0_16px_8px] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:12px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b]"${mine.length ? ' open' : ''}><summary>Đề nghị đặt giờ và đổi giờ của tôi${mine.length ? ` (${mine.length})` : ''}</summary>`;
  h += `<p class="[color:#475569] [font-size:14px] [margin-top:0]">${open.length ? 'Bấm vào <strong>ngày</strong> trên lịch (chế độ Tháng) hoặc <strong>ô giờ</strong> (chế độ Tuần/Ngày) để đăng ký giờ học thực hành. Bấm vào <strong>buổi thực hành sắp tới</strong> rồi chọn <strong>Đổi giờ học</strong> để đổi giờ.' : 'Hiện chưa có nội dung thực hành nào đặt giờ được.' + (hasMoves ? ' Bấm vào buổi thực hành sắp tới trên lịch rồi chọn Đổi giờ học để đổi giờ.' : '')}</p>`;
  if (mine.length) {
    h += '<ul class="[list-style:none] [padding:0] [margin:0] grid gap-[8px] [&_li]:[border:1px_solid_#e2e8f0] [&_li]:[border-radius:8px] [&_li]:[padding:8px_10px]">';
    for (const m of mine) {
      const cls = m.status === 'approved' ? 'green' : m.status === 'pending' ? 'gray' : 'red', to = slotLabel(m.to, m.toTeacher, m.toVehicle);
      const text = m.kind === 'move' ? `Đổi giờ: ${m.from.ngay} ${m.from.gio_bat_dau} → ${to}` : `${m.content} · ${to}`;
      h += `<li><span>#${m.id} · ${esc(text)}</span> <span class="dtlx-qldt-badge-${cls} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(m.statusLabel)}</span>`;
      if (m.status === 'infeasible') h += '<small> Khung giờ không còn khả dụng, hãy chọn lại.</small>';
      if (m.status === 'rejected' && m.adminNote) h += `<small> Lý do: ${esc(m.adminNote)}</small>`;
      if (m.status === 'pending') h += ` <button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-sb-withdraw="${m.id}">Rút đề nghị</button>`;
      h += '</li>';
    }
    h += '</ul>';
  }
  h += `<p class="dtlx-sb-status" id="dtlx-sb-liststatus" role="status" aria-live="polite"></p></details><script id="dtlx-sb-data" type="application/json">${safeJson(cfg)}</script></section>`;
  return { html: h, moves: Object.fromEntries(Object.keys(p.moves).map((k) => [k, true])), selfbook: p.until as string };
}

/** Các hành động sb_* mà qldt-selfbook.js gửi tới điểm cuối lịch. */
export async function selfbookAction(c: Ctx, body: Record<string, string>): Promise<{ ok: boolean; data: any; status: number }> {
  const a = body.calendar_action;
  let r;
  if (a === 'sb_slots') r = await api<any>(c, '/booking/slots', { query: { date: body.ngay, duration: body.duration, hang_muc: body.hang_muc } });
  else if (a === 'sb_move_slots') r = await api<any>(c, '/booking/slots', { query: { date: body.ngay, source: body.source_session_id } });
  else if (a === 'sb_book') r = await api<any>(c, '/booking/book', { body: { hangMuc: body.hang_muc, slot: body.slot, reason: body.reason } });
  else if (a === 'sb_move') r = await api<any>(c, '/booking/move', { body: { sourceSessionId: Number(body.source_session_id), slot: body.slot, reason: body.reason } });
  else if (a === 'sb_withdraw') r = await api<any>(c, `/booking/${Number(body.request_id) || 0}/withdraw`, { body: {} });
  else return { ok: false, status: 400, data: { message: 'Thao tác không hợp lệ.' } };
  return r.status < 400 ? { ok: true, status: 200, data: r.data } : { ok: false, status: r.status === 403 ? 403 : 409, data: { message: r.data?.message || 'Không thực hiện được.' } };
}

export const selfbookUrl = () => url('lich-ca-nhan');
