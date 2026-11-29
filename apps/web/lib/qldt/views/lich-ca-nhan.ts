/** Lịch tuần/tháng/ngày – port của views/lich-ca-nhan.php (trang + điểm cuối JSON mà qldt-calendar.js gọi). */
import { esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { loadPanel, selfbookAction } from './selfbook-panel';
import { reviewDialogs } from './dang-ky-lich';
import type { View } from '../router';

const SLUG = 'lich-ca-nhan';
const TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
const V = '?v=10';

/** Dựng khối lịch (dùng ở trang Lịch và ở Tổng quan của Giáo viên/Học viên). compact: bỏ dòng hướng dẫn, ô số liệu và bộ lọc để gọn trên Tổng quan. */
export async function buildCalendar(c: Ctx, q: Record<string, string> = {}, compact: boolean | 'light' = false): Promise<{ redirect?: Response; extraHead: string; html: string; scripts: string[]; student: boolean; data: any }> {
  const r = await api<any>(c, '/calendar/config', { query: q });
  if (r.status >= 400) return { redirect: new Response(null, { status: 303, headers: { location: url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }) } }), extraHead: '', html: '', scripts: [], student: false, data: null };
  const d = r.data, student = d.student, admin = d.admin;
  const config = {
    events: d.events, date: d.date, today: d.today, from: d.from, to: d.to, student, admin, csrf: c.me!.csrf, operation_token: d.token, endpoint: url(SLUG),
    initial_event: d.initial_event, initial_view: d.initial_view, class_filter: d.class_filter, teacher_filter: d.teacher_filter, vehicle_filter: d.vehicle_filter, type_filter: d.type_filter,
    moves: {}, selfbook: '', classes: d.classes, teachers: d.teachers, vehicles: d.vehicles, students: d.students, practice_categories: d.practice_categories,
  };
  // Đề nghị đặt/đổi giờ đang chờ chính người xem duyệt → hiện nổi bật trên lịch (sọc vàng)
  let waitingRows: any[] = [];
  if (!student) {
    const w = await api<any[]>(c, '/booking/waiting').catch(() => null);
    waitingRows = w && w.status === 200 && Array.isArray(w.data) ? w.data : [];
    (config as any).pending = w && w.status === 200 && Array.isArray(w.data) ? w.data.filter((e) => e.to?.ngay).map((e) => ({ id: e.id, kind: e.kind, student: e.studentName, date: e.to.ngay, start: e.to.gio_bat_dau, end: e.to.gio_ket_thuc, teacher: e.toTeacher, vehicle: e.toVehicle, label: e.kind === 'move' ? 'Đề nghị đổi giờ' : 'Đề nghị đăng ký giờ' })) : [];
    (config as any).pending_url = url('dang-ky-lich');
  }
  const panel = student ? await loadPanel(c, url(SLUG)) : null;
  if (panel) { config.moves = panel.moves as any; config.selfbook = panel.selfbook; }
  const opt = (rows: { id: number; name: string }[]) => rows.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const typeOpts = TYPES.map((t) => `<option>${esc(t)}</option>`).join('');
  let h = '';
  h += `<section id="dtlx-calendar" class="[max-width:none] w-full">
 <div class="dtlx-schedule-heading"><p>${student ? 'Bấm buổi học để xem giờ, giáo viên và địa điểm.' : 'Bấm ngày hoặc khung giờ để xếp lịch; bấm buổi để xem chi tiết và bấm Điểm danh. Kéo buổi sang ngày/giờ khác để đổi lịch.'}</p>${student ? '' : `<a class="dtlx-qldt-btn" href="${esc(url('lich-hoc', { bang: 1 }))}">Danh sách / Sửa lịch</a><button type="button" class="dtlx-schedule-add" data-calendar-new>+ Xếp lịch</button>`}</div>
 <div id="dtlx-calendar-status" class="dtlx-calendar-status" role="status" aria-live="polite"></div>
 <div class="grid [grid-template-columns:repeat(4,minmax(0,1fr))] gap-[12px] mb-[14px] max-[780px]:[grid-template-columns:repeat(2,minmax(0,1fr))]" id="dtlx-calendar-stats"></div>
 <div class="dtlx-schedule-main-card">
  <div class="dtlx-schedule-toolbar"><div class="dtlx-schedule-nav"><button type="button" data-calendar-nav="-1" aria-label="Kỳ trước">‹</button><button type="button" data-calendar-nav="1" aria-label="Kỳ sau">›</button><button type="button" data-calendar-today>Hôm nay</button></div><h2 id="dtlx-calendar-title"></h2><div class="dtlx-schedule-view-switch" aria-label="Chế độ xem">${[['month', 'Tháng'], ['week', 'Tuần'], ['day', 'Ngày']].map(([k, l]) => `<button type="button" data-calendar-view="${k}">${l}</button>`).join('')}</div></div>
  <div class="dtlx-calendar-filters"><label>Đến ngày<input type="date" data-calendar-date value="${esc(d.date)}"></label>
   ${admin ? `<label>Lớp<select data-calendar-filter="class_id"><option value="">Tất cả lớp</option>${opt(d.classes)}</select></label><label>Giáo viên<select data-calendar-filter="teacher_id"><option value="">Tất cả giáo viên</option>${opt(d.teachers)}</select></label>` : ''}
   ${!student ? `<label>Xe<select data-calendar-filter="vehicle_id"><option value="">Tất cả xe</option>${opt(d.vehicles)}</select></label>` : ''}
   <label>Loại<select data-calendar-filter="type"><option value="">Tất cả</option>${typeOpts}</select></label><button type="button" data-calendar-reset>Xóa lọc</button>
  </div>
  <div id="dtlx-calendar-grid" class="dtlx-calendar-container"></div>
  <p class="dtlx-schedule-hint">Lịch đã điểm danh được khóa đổi/hủy. Trên điện thoại, bấm buổi rồi sửa ngày/giờ thay cho kéo thả.</p>
 </div>
 <dialog id="dtlx-calendar-dialog" class="dtlx-calendar-dialog" aria-labelledby="dtlx-calendar-dialog-title"><form id="dtlx-calendar-form" class="dtlx-qldt-form">
  <div class="dtlx-calendar-dialog-head"><h2 id="dtlx-calendar-dialog-title">Chi tiết buổi học</h2><button type="button" data-calendar-close aria-label="Đóng">×</button></div><p id="dtlx-calendar-readonly"></p><div id="dtlx-calendar-error" role="alert"></div><input type="hidden" name="id"><input type="hidden" name="revision">
  <div class="dtlx-th-tabs" data-th-tabs hidden><button type="button" class="is-on" data-th-tab="info">Thông tin buổi</button><button type="button" data-th-tab="students">Học viên <span data-th-count></span></button></div>
  <div class="dtlx-th-panel" data-th-panel hidden>
   <p class="dtlx-th-msg" data-th-msg role="status"></p>
   <ul class="dtlx-th-list" data-th-list></ul>
   <div data-th-add hidden><label>Thêm học viên (tìm theo tên, số điện thoại hoặc mã hồ sơ)<input type="search" data-th-q placeholder="Gõ để tìm…" autocomplete="off"></label>
    <label class="dtlx-th-only"><input type="checkbox" data-th-only> Chỉ thêm vào buổi này (học bù), không xếp các buổi còn lại</label>
    <ul class="dtlx-th-list dtlx-th-results" data-th-results></ul>
    <small class="description">Mặc định học viên mới được xếp từ buổi này đủ số buổi hằng tuần và nhận thông báo kèm link học / địa chỉ.</small></div>
   <div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn" data-calendar-close>Đóng</button></div>
  </div>
  <div class="dtlx-qldt-field-row"><label>Lớp *<select name="lop_id" required></select></label><label>Loại *<select name="loai" required>${typeOpts}</select></label></div>
  <div class="dtlx-qldt-field-row"><label>Ngày *<input type="date" name="ngay" required></label><label>Giờ bắt đầu *<input type="time" name="gio_bat_dau" required></label><label>Giờ kết thúc *<input type="time" name="gio_ket_thuc" required></label></div>
  <div class="dtlx-qldt-field" data-repeat hidden><label>Lặp lại hằng tuần (cùng thứ, cùng giờ)<select name="lap_tuan"><option value="1">Không lặp — chỉ 1 buổi</option>${Array.from({ length: 11 }, (_, i) => `<option value="${i + 2}">Lặp trong ${i + 2} tuần (${i + 2} buổi)</option>`).join('')}</select></label><small class="description">Buổi trùng giáo viên/xe/lớp sẽ được bỏ qua và báo lại. Học viên chỉ nhận một thông báo.</small></div>
  <label data-adjust-reason hidden>Lý do điều chỉnh * <input name="adjust_reason" maxlength="300" placeholder="VD: Nhập nhầm giờ"></label>
  <label data-adjust-sync hidden class="dtlx-calendar-sync"><input type="checkbox" name="sync_hours" value="1"> Cập nhật luôn số giờ đã điểm danh của học viên theo giờ mới (tiến độ tăng/giảm tương ứng)</label>
  <div class="dtlx-qldt-field-row"><label>Giáo viên *<select name="giao_vien_id" required></select><small class="dtlx-free-teachers" data-free-teachers hidden></small></label><label>Xe tập lái<select name="xe_id"></select></label></div><label>Nội dung<input name="noi_dung" maxlength="1000"></label><div class="dtlx-qldt-field-row" data-flow-practice><label>Hạng mục thực hành<select name="hang_muc"></select></label></div><label data-flow-theory>Phòng học<input name="phong" maxlength="100" placeholder="VD: Phòng 1"></label><fieldset class="dtlx-flow-group"><legend>Học viên tham gia</legend><label data-flow-all><input type="radio" name="grp_mode" value="all" checked> Cả lớp</label> <label><input type="radio" name="grp_mode" value="pick"> Chọn học viên</label><div data-flow-pick hidden><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-flow-pick-all>Chọn / bỏ chọn tất cả</button><div data-flow-list class="dtlx-flow-list"></div><small>Học viên không được chọn sẽ không có tên trong buổi này, không bị tính vắng và chờ được xếp buổi khác. Buổi thực hành có thể chọn 1 hoặc nhiều học viên.</small></div><input type="hidden" name="participants_csv" value=""></fieldset><div class="dtlx-qldt-field-row"><label>Sân tập / địa điểm<input name="san_tap" maxlength="500"></label><label>Km thực hành<input name="so_km" type="number" min="0" step="0.1" value="0"></label></div>
  <div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-calendar-confirm-join hidden>Xác nhận tham gia</button><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-calendar-attendance href="#" hidden>Điểm danh</a><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-calendar-move hidden>Đổi giờ học</button><button type="button" class="dtlx-qldt-btn" data-calendar-adjust hidden>Điều chỉnh giờ (có lý do)</button><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-calendar-save>Lưu lịch</button><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-danger" data-calendar-delete>Hủy buổi</button><button type="button" class="dtlx-qldt-btn" data-calendar-close>Đóng</button></div>
 </form></dialog>
 <dialog id="dtlx-calendar-confirm" class="dtlx-calendar-dialog" aria-labelledby="dtlx-calendar-confirm-title"><h2 id="dtlx-calendar-confirm-title">Xác nhận thay đổi lịch</h2><p data-calendar-confirm-message></p><div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-confirm-yes>Đồng ý</button><button type="button" class="dtlx-qldt-btn" data-confirm-no>Quay lại</button></div></dialog>
 <noscript><p>Cần bật JavaScript để xếp lịch trực tiếp. ${student ? '' : `<a href="${esc(url('lich-hoc', { bang: 1 }))}">Mở danh sách lịch</a>`}</p></noscript>
</section>
${panel ? panel.html : ''}
<script id="dtlx-calendar-data" type="application/json">${safeJson(config)}</script>`;

  if (!student) h = h.replace('<div id="dtlx-calendar-grid"', '<p class="dtlx-schedule-hint" style="margin:6px 12px"><span style="display:inline-block;width:26px;height:12px;vertical-align:middle;border:2px solid #eaa800;background:repeating-linear-gradient(135deg,#fff3c4,#fff3c4 4px,#fff 4px,#fff 7px)"></span> <strong>Sọc vàng</strong>: đề nghị đang chờ bạn duyệt (bấm để duyệt) &nbsp;·&nbsp; <span style="display:inline-block;width:26px;height:12px;vertical-align:middle;outline:2px solid #f08c00"></span> <strong>Viền cam ✱</strong>: lịch vừa đổi</p><div id="dtlx-calendar-grid"');
  if (compact === 'light') h = h.replace('<div class="grid [grid-template-columns:repeat(4,minmax(0,1fr))] gap-[12px] mb-[14px] max-[780px]:[grid-template-columns:repeat(2,minmax(0,1fr))]" id="dtlx-calendar-stats">', '<div class="grid [grid-template-columns:repeat(4,minmax(0,1fr))] gap-[12px] mb-[14px] max-[780px]:[grid-template-columns:repeat(2,minmax(0,1fr))]" id="dtlx-calendar-stats" style="display:none">');
  else if (compact) h = h.replace('<div class="dtlx-schedule-heading">', '<div class="dtlx-schedule-heading" style="display:none">').replace('<div class="grid [grid-template-columns:repeat(4,minmax(0,1fr))] gap-[12px] mb-[14px] max-[780px]:[grid-template-columns:repeat(2,minmax(0,1fr))]" id="dtlx-calendar-stats">', '<div class="grid [grid-template-columns:repeat(4,minmax(0,1fr))] gap-[12px] mb-[14px] max-[780px]:[grid-template-columns:repeat(2,minmax(0,1fr))]" id="dtlx-calendar-stats" style="display:none">').replace('<div class="dtlx-calendar-filters">', '<div class="dtlx-calendar-filters" style="display:none">');
  if (!student && waitingRows.length) h += reviewDialogs(c, waitingRows.filter((e) => e.canReview && e.to?.ngay), new URL(c.req.url).pathname + new URL(c.req.url).search);
  return { extraHead: '', html: h, scripts: panel ? ['qldt-calendar', 'qldt-selfbook'] : ['qldt-calendar'], student, data: d };
}

export const view: View = {
  async get(c) {
    const q: Record<string, string> = {};
    for (const [k, v] of c.q.entries()) q[k] = v;
    const cal = await buildCalendar(c, q);
    if (cal.redirect) return cal.redirect;
    return layoutStart(c, SLUG, cal.student ? 'Lịch học của tôi' : 'Xếp lịch học & lịch dạy', { extraHead: cal.extraHead }) + flash(c) + cal.html + layoutEnd(cal.scripts);
  },

  /** Điểm cuối JSON (wp_send_json_*): form-urlencoded từ qldt-calendar.js. */
  async post(c, form) {
    const body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    if ((body.calendar_action || '').startsWith('sb_')) { const x = await selfbookAction(c, body); return json(x.ok ? { success: true, data: x.data } : { success: false, data: x.data }, x.status); }
    if ((body.calendar_action || '').startsWith('th_')) { // tab "Học viên" của buổi lý thuyết chung
      const id = Number(body.id) || 0, sid = Number(body.student_id) || 0;
      const t = body.calendar_action === 'th_roster' ? await api<any>(c, `/theory/sessions/${id}`)
        : body.calendar_action === 'th_candidates' ? await api<any>(c, `/theory/sessions/${id}/candidates`, { query: { q: body.q } })
        : body.calendar_action === 'th_add' ? await api<any>(c, `/theory/sessions/${id}/students`, { body: { studentId: sid, onlyThis: body.only === '1' } })
        : body.calendar_action === 'th_confirm' ? await api<any>(c, `/theory/sessions/${id}/confirm`, { body: {} })
        : body.calendar_action === 'th_staff_confirm' ? await api<any>(c, `/theory/sessions/${id}/students/${sid}/confirm`, { body: { on: body.on === '1' } })
        : body.calendar_action === 'th_remove' ? await api<any>(c, `/theory/sessions/${id}/students/${sid}`, { method: 'DELETE' }) : null;
      if (!t) return json({ success: false, data: { message: 'Thao tác không hợp lệ.' } }, 400);
      return json(t.status < 400 ? { success: true, data: t.data } : { success: false, data: { message: t.data?.message || 'Không thực hiện được.' } }, t.status < 400 ? 200 : t.status === 403 ? 403 : 409);
    }
    const r = await api<any>(c, '/calendar/write', { body });
    if (r.status >= 400) return json({ success: false, data: { message: r.data?.message || 'Không thể lưu lịch.', code: r.data?.code, suggest: r.data?.suggest } }, r.status === 403 ? 403 : r.status === 400 ? 409 : r.status);
    return json({ success: true, data: r.data });
  },
};
