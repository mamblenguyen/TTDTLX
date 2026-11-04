/** Đăng ký lịch học (staff): lịch tuần các đề nghị đặt/đổi giờ của học viên + hộp thoại duyệt – port của sb_render_staff_page. */
import { esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'dang-ky-lich';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekStart = (d: string) => addDay(d, -((new Date(Date.parse(d + 'T12:00:00Z')).getUTCDay() + 6) % 7));
const mins = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t ?? ''); return m ? +m[1] * 60 + +m[2] : -1; };
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`, dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const STAGES: Record<string, string> = { scheduler: 'người sắp lịch', teacher_source: 'giáo viên phụ trách', teacher_target: 'giáo viên nhận lịch mới', manager: 'quản lý' };
const SCRIPT = `<script>(function(){function dlg(id){return id?document.getElementById(id):null;}function open(id){var d=dlg(id);if(!d||d.tagName!=='DIALOG'||d.open)return;if(d.showModal)d.showModal();else d.setAttribute('open','');}function close(d){if(d.close)d.close();else d.removeAttribute('open');}document.addEventListener('click',function(e){var b=e.target.closest?e.target.closest('[data-sbc-open]'):null;if(b){open(b.getAttribute('data-sbc-open'));return;}var x=e.target.closest?e.target.closest('[data-sbc-close]'):null;if(x){close(x.closest('dialog'));return;}if(e.target.tagName==='DIALOG'&&e.target.classList.contains('dtlx-sbc-dialog'))close(e.target);});function fromHash(){var h=(location.hash||'').replace('#','');if(/^dk-\\d+$/.test(h))open(h);}window.addEventListener('hashchange',fromHash);fromHash();})();</script>`;

/** sb_lanes: xếp các khối trùng giờ thành nhiều làn. */
function lanes(blocks: any[]) {
  blocks.sort((x, y) => x.a - y.a || x.b - y.b);
  let ends: number[] = [], g = -1, gend = -1; const groups: number[] = [];
  for (const b of blocks) {
    if (b.a >= gend) { g++; ends = []; groups[g] = 1; }
    let lane = 0; while (ends[lane] !== undefined && ends[lane] > b.a) lane++;
    ends[lane] = b.b; gend = Math.max(gend, b.b); b.lane = lane; b.g = g; groups[g] = Math.max(groups[g], lane + 1);
  }
  for (const b of blocks) b.cols = groups[b.g];
  return blocks;
}
const blockClass = (e: any) => (e.status === 'approved' ? 'is-approved' : ['rejected', 'infeasible'].includes(e.status) ? 'is-rejected' : e.stage === 'manager' ? 'is-manager' : 'is-teacher') + (e.kind === 'move' ? ' is-move' : '');
const slotLabel = (e: any) => `${dmy(e.to.ngay)} · ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · GV ${e.toTeacher} · Xe ${e.toVehicle}`;

function detail(c: Ctx, e: any, admin: boolean): string {
  let h = `<h3>Yêu cầu #${e.id} · ${esc(e.studentName)}</h3>`, approve: string;
  if (e.kind === 'move') {
    h += `<p><strong>Loại:</strong> Đề nghị đổi lịch thực hành</p>${e.from ? `<p><strong>Lịch hiện tại:</strong> ${esc(`${e.from.ngay ?? ''} ${e.from.gio_bat_dau ?? ''}–${e.from.gio_ket_thuc ?? ''}`)}</p>` : ''}<p><strong>Đề nghị chuyển sang:</strong> ${esc(`${e.to.ngay} ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · GV ${e.toTeacher} · Xe ${e.toVehicle}`)}</p><p><strong>Lý do:</strong> ${esc(e.reason ?? '')}</p>`;
    approve = ['manager', 'scheduler'].includes(e.stage) ? 'Duyệt và đổi lịch' : 'Duyệt, chuyển bước tiếp';
  } else {
    h += `<p><strong>Loại:</strong> Học viên đăng ký giờ học</p><p><strong>Nội dung học:</strong> ${esc(e.content ?? '')}</p><p><strong>Khung giờ chọn:</strong> ${esc(slotLabel(e))}</p><p><strong>Ghi chú:</strong> ${esc(e.reason ?? '')}</p>`;
    approve = ['manager', 'scheduler'].includes(e.stage) ? 'Duyệt và tạo buổi học' : admin ? 'Duyệt thay giáo viên, chuyển quản lý' : 'Duyệt, chuyển quản lý';
  }
  h += `<p role="status"><strong>${esc(e.statusLabel)}</strong>${e.infeasible?.length ? ' — ' + esc((e.infeasible as string[]).join(' ')) : ''}</p>`;
  if ((e.history as any[])?.length) h += `<ul class="dtlx-qldt-flow-history">${(e.history as any[]).map((x) => `<li>${esc(`${x.at} · ${Object.entries(STAGES).reduce((t, [k, v]) => t.split(k).join(v), String(x.event))}${x.note ? ' — ' + x.note : ''}`)}</li>`).join('')}</ul>`;
  if (e.canReview) h += `<form method="post" class="dtlx-qldt-form dtlx-qldt-flow-review"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="business_action" value="booking_review"><input type="hidden" name="request_id" value="${e.id}"><input type="hidden" name="approval_stage" value="${esc(e.stage)}"><div class="dtlx-qldt-field"><label>Ý kiến (bắt buộc khi từ chối)</label><textarea name="admin_note" rows="3"></textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary" name="decision" value="approve">${esc(approve)}</button><button class="dtlx-qldt-btn dtlx-qldt-btn-danger" name="decision" value="reject">Từ chối</button></div></form>`;
  return h;
}

export const view: View = {
  async get(c) {
    const admin = c.me!.role === 'admin', today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const wq = c.q.get('tuan') ?? '', teacher = admin ? parseInt(c.q.get('giao_vien') ?? '0', 10) || 0 : 0;
    const waitRes = await api<any[]>(c, '/booking/waiting');
    if (waitRes.status >= 400) return redirect(url('dashboard', { msg: (waitRes.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    const waiting = waitRes.data;
    let week: string;
    if (/^\d{4}-\d{2}-\d{2}$/.test(wq)) week = weekStart(wq);
    else { const next = waiting.find((e) => e.to.ngay >= today)?.to.ngay ?? ''; week = weekStart(next || (waiting[0]?.to.ngay ?? today)); }
    const days = Array.from({ length: 7 }, (_, i) => addDay(week, i));
    const er = await api<any[]>(c, '/booking/staff', { query: { from: days[0], to: days[6], teacherId: teacher ? String(teacher) : undefined } });
    const entries: any[] = Array.isArray(er.data) ? er.data : [];
    const link = (w: string) => esc(url(SLUG, { tuan: w, ...(teacher ? { giao_vien: teacher } : {}) }));
    let h = layoutStart(c, SLUG, 'Đăng ký lịch học', { extraHead: '<link rel="stylesheet" href="/legacy/qldt-selfbook.css?v=1">' }) + flash(c);
    h += '<div class="dtlx-qldt-card"><h2>Đăng ký và đổi lịch học của học viên</h2><p>Lịch tuần chỉ hiện các khung giờ học viên đăng ký hoặc đề nghị đổi. Bấm vào một khung để xem chi tiết và duyệt. Giáo viên duyệt trước, quản lý duyệt cuối.</p>';
    if (waiting.length) h += `<div class="dtlx-sbc-waiting" role="status"><strong>${waiting.length} đề nghị đang chờ bạn duyệt:</strong><ul>${waiting.slice(0, 8).map((e) => `<li><a href="${link(weekStart(e.to.ngay))}#dk-${e.id}">${esc(`${dm(e.to.ngay)} ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · ${e.studentName} · ${e.kind === 'move' ? 'đổi lịch' : e.content}`)}</a></li>`).join('')}</ul></div>`;
    h += `<div class="dtlx-sbc-toolbar"><a class="dtlx-qldt-btn" href="${link(addDay(week, -7))}" aria-label="Tuần trước">‹</a><a class="dtlx-qldt-btn" href="${link(weekStart(today))}">Tuần này</a><a class="dtlx-qldt-btn" href="${link(addDay(week, 7))}" aria-label="Tuần sau">›</a><strong>${esc(dmy(week) + ' – ' + dmy(days[6]))}</strong>`;
    if (admin) {
      const cfg = await api<any>(c, '/calendar/config');
      h += `<form method="get" class="dtlx-sbc-filter" action="${esc(url(SLUG))}"><input type="hidden" name="tuan" value="${esc(week)}"><label>Giáo viên <select name="giao_vien" onchange="this.form.submit()"><option value="0">Tất cả</option>${((cfg.data?.teachers ?? []) as any[]).map((t) => `<option value="${t.id}"${teacher === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><noscript><button class="dtlx-qldt-btn" type="submit">Lọc</button></noscript></form>`;
    }
    h += '</div><ul class="dtlx-sbc-legend"><li class="is-teacher">Chờ giáo viên</li><li class="is-manager">Chờ quản lý</li><li class="is-approved">Đã duyệt</li><li class="is-rejected">Từ chối / không thực hiện</li><li class="is-move-key">⇄ Đề nghị đổi lịch</li></ul>';
    const px = 46, by: Record<string, any[]> = Object.fromEntries(days.map((d) => [d, []]));
    for (const e of entries) {
      const a = mins(e.to.gio_bat_dau), b = mins(e.to.gio_ket_thuc); if (a < 0 || b <= a || !by[e.to.ngay]) continue;
      by[e.to.ngay].push({ a, b, class: blockClass(e), id: e.id, text: (e.kind === 'move' ? '⇄ ' : '') + e.studentName, sub: (e.kind === 'move' ? 'Đổi lịch · ' : (e.content ?? '') + ' · ') + 'GV ' + e.toTeacher, time: `${e.to.gio_bat_dau}–${e.to.gio_ket_thuc}`, status: e.statusLabel });
    }
    let lo = 360, hi = 1260; for (const l of Object.values(by)) for (const b of l) { lo = Math.min(lo, Math.floor(b.a / 60) * 60); hi = Math.max(hi, Math.ceil(b.b / 60) * 60); }
    const names = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    h += `<div class="dtlx-sbc" role="group" aria-label="Lịch đăng ký và đổi lịch học tuần"><div class="dtlx-sbc-head"><div class="dtlx-sbc-corner"></div>${days.map((d, i) => `<div class="dtlx-sbc-dayhead${d === today ? ' is-today' : ''}"><strong>${names[i]}</strong> ${esc(dm(d))}</div>`).join('')}</div><div class="dtlx-sbc-body" style="height:${Math.round((hi - lo) / 60 * px)}px"><div class="dtlx-sbc-hours">${Array.from({ length: Math.ceil((hi - lo) / 60) }, (_, i) => `<div style="height:${px}px">${esc(clock(lo + i * 60))}</div>`).join('')}</div>`;
    for (const d of days) {
      h += `<div class="dtlx-sbc-col${d === today ? ' is-today' : ''}" style="background-size:100% ${px}px">`;
      for (const b of lanes(by[d])) h += `<button type="button" class="dtlx-sbc-block ${esc(b.class)}" data-sbc-open="dk-${b.id}" style="${esc(`top:${Math.round((b.a - lo) / 60 * px * 10) / 10}px;height:${Math.max(28, Math.round(((b.b - b.a) / 60 * px - 2) * 10) / 10)}px;left:${Math.round(b.lane * 10000 / b.cols) / 100}%;width:${Math.round(10000 / b.cols) / 100}%`)}" title="${esc(`${b.time} · ${b.text} · ${b.status}`)}"><span class="dtlx-sbc-time">${esc(b.time)}</span> <strong>${esc(b.text)}</strong><small>${esc(b.sub)}</small></button>`;
      h += '</div>';
    }
    h += '</div></div>';
    for (const e of entries) h += `<dialog class="dtlx-sb-dialog dtlx-sbc-dialog" id="dk-${e.id}" aria-label="Chi tiết yêu cầu #${e.id}"><div class="dtlx-sb-dialog-head"><h2>${e.kind === 'move' ? 'Đề nghị đổi lịch' : 'Đăng ký lịch học'}</h2><button type="button" class="dtlx-sb-close" data-sbc-close aria-label="Đóng">×</button></div><div class="dtlx-sb-dialog-body">${detail(c, e, admin)}</div></dialog>`;
    if (!entries.length) h += `<p class="dtlx-sbc-empty">Tuần này chưa có đăng ký hoặc đề nghị đổi lịch nào${waiting.length ? '. Xem danh sách đang chờ ở phía trên.' : '.'}</p>`;
    return h + '</div>' + SCRIPT + layoutEnd();
  },

  async post(c, form) {
    const f = (k: string) => String(form.get(k) ?? ''), id = Number(f('request_id')) || 0;
    if (f('business_action') !== 'booking_review') return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    const r = await api<any>(c, `/booking/${id}/review`, { body: { approve: f('decision') === 'approve', stage: f('approval_stage'), note: f('admin_note') } });
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
  },
};
