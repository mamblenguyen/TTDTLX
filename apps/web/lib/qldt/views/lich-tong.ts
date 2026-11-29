/** Lịch tổng: bảng 1 ngày, mỗi giáo viên một cột, mỗi dòng 30 phút – port của schedule-board.php + views/lich-tong.php. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'lich-tong';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
const SET = { start: '06:00', end: '21:00', step: 30, rowPx: 26 };
const mins = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : -1; };
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const DAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(Date.parse(d + 'T12:00:00Z')).toISOString().slice(0, 10) === d;

/** board_cell_state: '' = bấm được; còn lại là lý do không bấm được. */
export function cellState(data: any, teacher: number, a: number, b: number, date: string, today: string, nowMin: number): string {
  if (date < today || (date === today && a < nowMin)) return 'past';
  for (const blk of data.blocks) if (blk.teacher === teacher && a < blk.b && b > blk.a) return 'leave';
  const w = data.windows[teacher];
  if (w?.length && !w.some((x: number[]) => a >= x[0] && b <= x[1])) return 'off';
  return '';
}

export const view: View = {
  async get(c) {
    const q = c.q.get('ngay') ?? '';
    const [boardRes, cfgRes] = await Promise.all([api<any>(c, '/board', { query: { date: isDate(q) ? q : undefined } }), api<any>(c, '/calendar/config')]);
    if (boardRes.status >= 400) return redirect(url('dashboard', { msg: boardRes.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const data = boardRes.data, cfg = cfgRes.data, date = isDate(q) ? q : data.today;
    const step = SET.step, px = SET.rowPx;
    let lo = mins(SET.start), hi = mins(SET.end);
    for (const s of data.sessions) { lo = Math.min(lo, Math.floor(s.a / 60) * 60); hi = Math.max(hi, Math.ceil(s.b / 60) * 60); }
    const rows = Math.floor((hi - lo) / step);
    const prev = addDay(date, -1), next = addDay(date, 1), dow = new Date(Date.parse(date + 'T12:00:00Z')).getUTCDay();
    const board = (d: string) => esc(url(SLUG, { ngay: d }));
    let h = layoutStart(c, SLUG, 'Lịch tổng', ) + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Lịch tổng ngày ${esc(DAYS[dow] + ' ' + dmy(date))}</h2>`;
    h += '<p>Mỗi giáo viên một cột. Ô <strong>trống</strong> bấm được để xếp buổi thực hành cho học viên; ô xám là giáo viên nghỉ hoặc ngoài giờ nhận dạy; bấm vào buổi đã có để xem hoặc sửa.</p>';
    h += `<div class="dtlx-bd-toolbar"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${board(prev)}" aria-label="Hôm trước">‹</a><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${board(data.today)}">Hôm nay</a><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${board(next)}" aria-label="Hôm sau">›</a>`;
    h += `<form method="get" action="${esc(url(SLUG))}" class="dtlx-bd-date"><label>Chọn ngày <input type="date" name="ngay" value="${esc(date)}" onchange="this.form.submit()"></label><noscript><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" type="submit">Xem</button></noscript></form>`;
    h += '<button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" onclick="window.print()">In lịch ngày</button>';
    h += `<form method="post" class="dtlx-bd-export" action="${esc(url(SLUG))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="dtlx_action" value="xuat-excel"><label><span class="dtlx-cap" data-short="Từ ngày">Xuất Excel từ</span> <input type="date" name="tu" value="${esc(date.slice(0, 8) + '01')}" required></label><label><span class="dtlx-cap" data-short="Đến ngày">đến</span> <input type="date" name="den" value="${esc(new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).toISOString().slice(0, 10))}" required></label><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" type="submit">Xuất Excel</button></form>`;
    h += '<span class="dtlx-bd-legend"><i class="is-free"></i>Trống <i class="is-busy"></i>Có buổi <i class="is-off"></i>Nghỉ / ngoài giờ</span></div>';
    if (!data.teachers.length) h += '<p class="dtlx-sb-note">Chưa có giáo viên đang làm việc.</p></div>';
    else {
      h += `<div class="dtlx-bd" id="dtlx-bd" style="--bd-cols:${data.teachers.length};--bd-row:${px}px"><div class="dtlx-bd-head"><div class="sticky [left:0] [z-index:5] bg-[#f1f5f9] [padding:8px_6px] font-bold text-[13px]">Giờ</div>${data.teachers.map((t: any) => `<div class="[padding:8px_6px] font-bold text-[13px] text-center text-[#0d2b6b] [border-left:1px_solid_#e2e8f0] whitespace-nowrap overflow-hidden [text-overflow:ellipsis]" title="${esc(t.name)}">${esc(t.name)}</div>`).join('')}</div><div class="dtlx-bd-body" style="height:${rows * px}px"><div class="dtlx-bd-hours">`;
      for (let m = lo; m < hi; m += step) h += `<div style="height:${px}px">${m % 60 === 0 ? esc(clock(m)) : ''}</div>`;
      h += '</div>';
      for (const tc of data.teachers as any[]) {
        h += `<div class="relative [border-left:1px_solid_#e2e8f0]" data-teacher="${tc.id}">`;
        for (let m = lo; m < hi; m += step) {
          if (data.sessions.some((s: any) => s.teacher === tc.id && m < s.b && m + step > s.a)) { h += `<div class="dtlx-bd-cell is-busy" style="height:${px}px"></div>`; continue; }
          const st = cellState(data, tc.id, m, m + step, date, data.today, data.nowMinutes);
          h += st === '' ? `<button type="button" class="dtlx-bd-cell is-free" style="height:${px}px" data-time="${esc(clock(m))}" aria-label="${esc('Xếp lịch ' + tc.name + ' lúc ' + clock(m))}"></button>`
            : `<div class="dtlx-bd-cell is-off is-${esc(st)}" style="height:${px}px" title="${esc(st === 'leave' ? 'Giáo viên nghỉ' : st === 'off' ? 'Ngoài giờ nhận dạy' : 'Đã qua')}"></div>`;
        }
        for (const s of (data.sessions as any[]).filter((x) => x.teacher === tc.id)) {
          const top = (s.a - lo) / step * px, hh = Math.max(px - 2, (s.b - s.a) / step * px - 2), cls = s.type === 'Thực hành' ? 'is-th' : s.type === 'Lý thuyết' ? 'is-lt' : 'is-other';
          h += `<a class="dtlx-bd-session ${cls}${s.locked ? ' is-locked' : ''}" href="${esc(url('lich-ca-nhan', { event: s.id, ngay: date }))}" style="top:${Math.round(top * 10) / 10}px;height:${Math.round(hh * 10) / 10}px" title="${esc(`${s.start}–${s.end} · ${s.who} · ${s.content}`)}"><span class="dtlx-bd-time">${esc(s.start + '–' + s.end)}</span> <strong>${esc(s.who)}</strong><small>${esc((s.content || s.type) + (s.vehicle_name ? ' · ' + s.vehicle_name : ''))}</small></a>`;
        }
        for (const blk of (data.blocks as any[]).filter((x) => x.teacher === tc.id)) {
          const a = Math.max(lo, blk.a), b = Math.min(hi, blk.b); if (b <= a) continue;
          h += `<div class="absolute [left:0] [right:0] [z-index:1] [box-sizing:border-box] [background:repeating-linear-gradient(135deg,_#e8edf3,_#e8edf3_5px,_#d5dce5_5px,_#d5dce5_10px)] [border:1px_dashed_#94a3b8] text-[#475569] text-[11px] [padding:1px_4px] [pointer-events:none]" style="top:${Math.round((a - lo) / step * px * 10) / 10}px;height:${Math.round((b - a) / step * px * 10) / 10}px" title="${esc('Nghỉ: ' + blk.reason)}"><small>Nghỉ</small></div>`;
        }
        h += '</div>';
      }
      h += '</div></div></div>';
    }
    // Danh sách buổi dạy từng giáo viên trong ngày
    h += '<p class="max-[768px]:!block hidden [margin:8px_0] [padding:8px_12px] bg-[#eef3ff] rounded-[8px] text-[#1c3d8f] text-[13px]">Trên điện thoại, lưới giáo viên × giờ được thay bằng danh sách lịch dạy từng giáo viên bên dưới. Để xếp lịch, bấm Xếp lịch hoặc mở Lịch.</p>';
    h += `<div class="dtlx-qldt-card dtlx-bd-list"><h2>Lịch dạy từng giáo viên ngày ${esc(dmy(date))}</h2>`;
    let any = false;
    for (const tc of data.teachers as any[]) {
      const list = (data.sessions as any[]).filter((s) => s.teacher === tc.id).sort((x, y) => x.a - y.a), leave = (data.blocks as any[]).filter((b) => b.teacher === tc.id);
      if (!list.length && !leave.length) continue; any = true;
      h += `<section class="dtlx-bd-list-teacher"><h3>${esc('GV ' + tc.name)}</h3><ul>`;
      for (const s of list) h += `<li><strong>${esc(s.start + '–' + s.end)}</strong> · ${esc(s.who)} · ${esc(s.content || s.type)}${s.vehicle_name ? ' · Xe ' + esc(s.vehicle_name) : ''}</li>`;
      for (const b of leave) h += `<li class="is-leave"><strong>${esc(clock(b.a) + '–' + clock(b.b))}</strong> · Nghỉ${b.reason ? ': ' + esc(b.reason) : ''}</li>`;
      h += '</ul></section>';
    }
    if (!any) h += '<p>Chưa có buổi dạy nào trong ngày.</p>';
    h += '</div>';
    // Hộp thoại xếp lịch + dữ liệu cho qldt-board.js
    const classHang: Record<number, string> = {}, classLoc: Record<number, string> = {};
    for (const s of cfg.students as any[]) { const k = (cfg.classes as any[]).find((x) => x.id === s.class_id); if (k && !(s.class_id in classHang)) { classHang[s.class_id] = k.license; classLoc[s.class_id] = k.location; } }
    const config = { date, today: data.today, students: cfg.students, class_hang: classHang, class_loc: classLoc, teachers: data.teachers, vehicles: data.vehicles, sessions: data.sessions, categories: cfg.practice_categories, csrf: c.me!.csrf, operation_token: cfg.token, endpoint: url('lich-ca-nhan'), mine: c.me!.id };
    h += `<dialog id="dtlx-bd-dialog" class="dtlx-sb-dialog" aria-labelledby="dtlx-bd-title"><div class="dtlx-sb-dialog-head"><h2 id="dtlx-bd-title">Xếp buổi thực hành</h2><button type="button" class="dtlx-sb-close" data-bd-close aria-label="Đóng">×</button></div><div class="dtlx-sb-dialog-body"><p class="dtlx-bd-where" id="dtlx-bd-where"></p><form id="dtlx-bd-form" class="dtlx-qldt-form"><div class="dtlx-qldt-field"><label for="dtlx-bd-search">Học viên</label><input type="search" id="dtlx-bd-search" autocomplete="off" placeholder="Gõ tên học viên để tìm"><select id="dtlx-bd-student" size="6" aria-label="Danh sách học viên" required></select><p class="dtlx-bd-progress" id="dtlx-bd-progress" aria-live="polite"></p></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label for="dtlx-bd-cat">Hạng mục</label><select id="dtlx-bd-cat"></select></div><div class="dtlx-qldt-field"><label for="dtlx-bd-dur">Thời lượng</label><select id="dtlx-bd-dur">`;
    for (let m = 30; m <= 480; m += 30) h += `<option value="${m}"${m === 60 ? ' selected' : ''}>${m >= 60 ? Math.floor(m / 60) + ' giờ' + (m % 60 ? ' ' + (m % 60) + ' phút' : '') : m + ' phút'}</option>`;
    h += `</select></div></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label for="dtlx-bd-teacher">Giáo viên</label><select id="dtlx-bd-teacher"></select></div><div class="dtlx-qldt-field"><label for="dtlx-bd-time">Giờ bắt đầu</label><input type="time" id="dtlx-bd-time" step="1800" required></div><div class="dtlx-qldt-field"><label for="dtlx-bd-vehicle">Xe tập lái</label><select id="dtlx-bd-vehicle"></select></div></div><p class="dtlx-sb-status" id="dtlx-bd-status" role="status" aria-live="polite"></p><div class="dtlx-qldt-form-actions"><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-bd-save">Xếp lịch</button><button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-bd-close>Đóng</button></div></form></div></dialog><script id="dtlx-bd-data" type="application/json">${safeJson(config)}</script>`;
    return h + layoutEnd(['qldt-board']);
  },

  async post(c, form) {
    if (String(form.get('dtlx_action') ?? '') !== 'xuat-excel') return redirect(url(SLUG));
    const tu = String(form.get('tu') ?? ''), den = String(form.get('den') ?? '');
    const fail = (m: string) => redirect(url(SLUG, { msg: m, type: 'error' }));
    if (!isDate(tu) || !isDate(den) || tu > den) return fail('Khoảng ngày xuất không hợp lệ.');
    if (Date.parse(den) - Date.parse(tu) > 92 * 864e5) return fail('Chỉ xuất tối đa 3 tháng mỗi lần.');
    const res = await fetch(`${process.env.API_URL || 'http://localhost:4000'}/api/board/export.xlsx?from=${tu}&to=${den}`, { headers: { cookie: c.cookie }, cache: 'no-store' });
    if (!res.ok) return fail(((await res.json().catch(() => ({}))) as any).message || 'Không thể xuất Excel.');
    return new Response(await res.arrayBuffer(), { headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'content-disposition': res.headers.get('content-disposition') || 'attachment; filename="lich-tong.xlsx"', 'cache-control': 'no-store' } });
  },
};
