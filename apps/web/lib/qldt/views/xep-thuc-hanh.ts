/** Chờ xếp thực hành: học viên đã xong lý thuyết, còn thiếu thực hành; gợi ý giờ rảnh (thầy + xe) và xếp buổi một chạm. */
import { dmy, esc, url } from '../html';
import { api, isAdmin, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { Ctx } from '../session';
import type { View } from '../router';

const SLUG = 'xep-thuc-hanh';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];
const when = (s: string) => (s ? `${wd(s.slice(0, 10))} ${dmy(s.slice(0, 10))} ${s.slice(11)}` : '');
const CATS: [string, string][] = [['sa_hinh', 'Sa hình'], ['duong_truong', 'Đường trường (DAT)']];
const ALL_CATS: [string, string][] = [['san_tho', 'Sân thô (tự chọn)'], ...CATS];
/** Nút thao tác xếp chồng / xuống dòng thay vì tràn khỏi ô (cả bảng desktop lẫn dạng thẻ trên mobile). */
const ACT_CSS = '<style>.dtlx-xth-acts{display:flex;flex-wrap:wrap;gap:6px;max-width:220px}.dtlx-xth-acts form{margin:0}.dtlx-xth-acts .dtlx-qldt-btn{white-space:nowrap}@media (max-width:782px){.dtlx-xth-acts{max-width:none;justify-content:flex-end}}</style>';
const WANT: [string, string][] = [['', 'Chưa hỏi'], ['yes', 'Có học'], ['no', 'Không học']];
const PLAN_CSS = '<style>.dtlx-xth-stu{margin:14px 0 0;border:1px solid #e4e7ec;border-radius:12px;padding:6px 14px 8px}.dtlx-xth-stu h3{margin:8px 0 4px;font-size:16px}.dtlx-xth-stu h3 small{font-weight:400;color:#667085}.dtlx-xth-item{display:grid;grid-template-columns:22px 130px minmax(190px,1.2fr) minmax(170px,1fr) minmax(0,1.3fr);gap:6px 12px;align-items:center;padding:9px 0;border-top:1px solid #eef0f4;cursor:pointer}.dtlx-xth-stu h3+.dtlx-xth-item{border-top:0}.dtlx-xth-cat{font-weight:700}.dtlx-xth-note{color:#667085;font-size:13px}.dtlx-xth-all{display:flex;gap:8px;align-items:center;margin:6px 0;cursor:pointer;font-weight:600}.dtlx-qldt-card.dtlx-xth-wide{max-width:none!important;width:auto}@media (max-width:782px){.dtlx-xth-item{grid-template-columns:22px 1fr;gap:2px 10px}.dtlx-xth-item>*:not(input){grid-column:2}.dtlx-xth-item input{grid-row:1 / span 4;align-self:start;margin-top:3px}}.dtlx-xth-plan{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:0 0 12px}.dtlx-xth-plan .dtlx-qldt-btn{white-space:normal}.dtlx-xth-sel{width:18px;height:18px;margin:0}@media (max-width:782px){.dtlx-xth-plan .dtlx-qldt-btn{width:100%}}</style>';
const chips = (needs: any[]) => needs.map((n) => `<span class="dtlx-qldt-badge dtlx-qldt-badge-red" style="margin:2px 4px 2px 0;display:inline-block">${esc(n.text)}</span>`).join('');

/** Ô "Sân thô (tự chọn)" trên danh sách: tiến độ, lựa chọn của học viên (đổi ngay), nút gợi ý. */
function sanThoCell(c: Ctx, s: any): string {
  const st = s.sanTho;
  if (!st) return '<small>—</small>';
  const sel = `<form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="want"><input type="hidden" name="studentId" value="${s.id}"><select name="want" onchange="this.form.submit()" aria-label="Học sân thô">${WANT.map(([k, l]) => `<option value="${k}"${k === st.want ? ' selected' : ''}>${l}</option>`).join('')}</select></form>`;
  const tone = st.complete ? 'green' : st.want === 'no' ? 'gray' : 'blue';
  return `<span class="dtlx-qldt-badge dtlx-qldt-badge-${tone}">${esc(st.done)}/${st.min}${st.max > st.min ? '–' + st.max : ''} buổi</span>${st.upcoming ? ` <small>đã xếp ${st.upcoming}</small>` : ''}<br>${sel}${st.open && st.want === 'yes' && s.classId ? ` <a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { id: s.id, loai: 'san_tho' }))}">Gợi ý sân thô</a>` : ''}`;
}

/** Xếp trọn gói: xem trước cả gói buổi thực hành cho nhiều học viên, bỏ chọn buổi không muốn, rồi lưu và báo một lượt. */
async function planView(c: Ctx): Promise<string | Response> {
  let ids = [...new Set(c.q.getAll('ids').flatMap((x) => x.split(',')).map(Number).filter((n) => n > 0))];
  const days = [7, 14, 21, 30].includes(Number(c.q.get('days'))) ? Number(c.q.get('days')) : 14;
  const all = c.q.get('all') === '1';
  if (all && !ids.length) {   // "Xếp tự động tất cả": mọi học viên đã có lớp và chưa có buổi thực hành sắp tới
    const qr = await api<any>(c, '/practice/queue', { query: {} });
    ids = ((qr.data?.items ?? []) as any[]).filter((x) => x.classId && !x.upcoming).map((x) => Number(x.id)).slice(0, 60);
  }
  if (!ids.length) return redirect(url(SLUG, { msg: all ? 'Hiện chưa có học viên nào cần xếp tự động (cần có lớp và chưa có buổi thực hành sắp tới).' : 'Hãy chọn ít nhất một học viên để xếp trọn gói.', type: 'error' }));
  const r = await api<any>(c, '/practice/plan', { body: { studentIds: ids, days } });
  if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
  const d = r.data, items = d.items as any[], max = d.maxPerSession as number;
  let h = layoutStart(c, SLUG, 'Xếp trọn gói') + flash(c) + ACT_CSS + PLAN_CSS;
  h += `<div class="dtlx-qldt-card"><h2>Xếp trọn gói — xem trước</h2><p><a href="${esc(url(SLUG))}">← Danh sách chờ xếp thực hành</a></p>`
    + `<p class="description">Hệ thống đề xuất sẵn các buổi còn thiếu (sân thô cho người chọn học, sa hình, đường trường) vào giờ thầy và xe còn trống, mỗi học viên tối đa một buổi mỗi ngày. Bỏ chọn buổi nào không muốn. Khi bấm <strong>Xếp và báo</strong>, từng buổi vẫn được kiểm tra lại đầy đủ rồi mỗi học viên nhận <strong>một tin</strong> liệt kê mọi buổi mới (học viên không dùng app được đưa vào danh sách báo tay qua Zalo).</p>`
    + `<form method="get" action="${esc(url(SLUG))}" class="dtlx-qldt-inline-filter"><input type="hidden" name="plan" value="1">${ids.map((i) => `<input type="hidden" name="ids" value="${i}">`).join('')}<label>Xếp trong <select name="days" data-no-search onchange="this.form.submit()">${[7, 14, 21, 30].map((n) => `<option value="${n}"${n === days ? ' selected' : ''}>${n} ngày tới</option>`).join('')}</select></label></form>`;
  h += `<p><strong>Học viên:</strong> ${(d.students as any[]).map((s) => `<span class="dtlx-qldt-badge dtlx-qldt-badge-blue" style="margin:2px 4px 2px 0;display:inline-block">${esc(s.name)}${s.className ? ' · ' + esc(s.className) : ''}</span>`).join('') || '—'}</p>`;
  for (const s of d.skipped as any[]) h += `<p class="description"><strong>${esc(s.name)}:</strong> ${esc(s.reason)}</p>`;
  for (const s of d.shortfalls as any[]) h += `<p class="dtlx-qldt-notice dtlx-qldt-notice-error" role="alert"><strong>${esc(s.studentName)}</strong>: chưa đủ giờ trống cho ${s.missing} buổi ${esc(String(s.label).toLowerCase())} trong ${days} ngày tới. Thử chọn nhiều ngày hơn hoặc xếp tay phần còn lại.</p>`;
  h += '</div>';
  if (!items.length) return h + `<div class="dtlx-qldt-card"><p class="dtlx-qldt-notice-empty">Không có buổi nào để xếp.</p></div>` + layoutEnd();
  const rows = [...items].sort((a, b) => String(a.studentName).localeCompare(String(b.studentName), 'vi') || (a.date + a.start).localeCompare(b.date + b.start));
  const slim = items.map((i) => ({ key: i.key, studentId: i.studentId, category: i.category, date: i.date, start: i.start, end: i.end, teacherId: i.teacherId, vehicleId: i.vehicleId, joinSessionId: i.joinSessionId, group: i.group, seats: i.seats }));
  h += `<form method="post" class="dtlx-qldt-card dtlx-qldt-form dtlx-xth-wide" action="${esc(url(SLUG))}">${csrf(c)}<input type="hidden" name="do" value="plan_confirm"><input type="hidden" name="data" value="${esc(JSON.stringify(slim))}">`
    + `<h2>Các buổi đề xuất (${items.length})</h2><label class="dtlx-xth-all"><input type="checkbox" class="dtlx-xth-sel" checked data-xth-pick-all> Chọn hoặc bỏ chọn tất cả</label>`
    + [...new Set(rows.map((i) => i.studentId))].map((sid) => {
      const mine = rows.filter((i) => i.studentId === sid);
      return `<section class="dtlx-xth-stu"><h3>${esc(mine[0].studentName)} <small>${mine.length} buổi</small></h3>${mine.map((i) => `<label class="dtlx-xth-item"><input type="checkbox" class="dtlx-xth-sel" name="pick" value="${esc(i.key)}" checked${i.group ? ` data-group="${esc(i.group)}" data-lead="${i.seats === 1 ? 1 : 0}"` : ''}>`
        + `<span class="dtlx-xth-cat">${esc(i.label)}</span><span class="dtlx-xth-when">${esc(wd(i.date))} ${esc(dmy(i.date))} · ${esc(i.start)}–${esc(i.end)}${i.night ? ' <span class="dtlx-qldt-badge dtlx-qldt-badge-blue">buổi tối</span>' : ''}</span><span class="dtlx-xth-who">${esc(i.teacherName)} · ${esc(i.plate)}</span>`
        + `<span class="dtlx-xth-note">${i.category === 'san_tho' ? (i.joinSessionId ? `Ghép buổi đã có · ${i.seats}/${max} học viên` : i.seats === 1 ? `Mở buổi nhóm mới (tối đa ${max})` : `Ghép buổi nhóm · ${i.seats}/${max} học viên`) : ''}</span></label>`).join('')}</section>`;
    }).join('')
    + `<p class="description">Bỏ chọn người mở buổi sân thô nhóm thì những người ghép vào buổi đó cũng được bỏ chọn theo.</p>`
    + `<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-dtlx-confirm="Xếp các buổi đã chọn và báo học viên một lượt?" data-dtlx-confirm-title="Xếp trọn gói" data-dtlx-confirm-button="Xếp và báo" data-dtlx-confirm-danger="0">Xếp và báo học viên</button> <a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Hủy</a></div></form>`;
  h += `<script>(function(){var f=document.querySelector('form [data-xth-pick-all]');if(!f)return;var form=f.form,boxes=function(){return Array.prototype.slice.call(form.querySelectorAll('input[name=pick]'))};
f.addEventListener('change',function(){boxes().forEach(function(b){b.checked=f.checked})});
form.addEventListener('change',function(e){var t=e.target;if(t.name!=='pick')return;var g=t.getAttribute('data-group');if(g){boxes().forEach(function(b){if(b.getAttribute('data-group')!==g)return;if(!t.checked&&t.getAttribute('data-lead')==='1')b.checked=false;if(t.checked&&t.getAttribute('data-lead')!=='1'){var lead=boxes().filter(function(x){return x.getAttribute('data-group')===g&&x.getAttribute('data-lead')==='1'})[0];if(lead)lead.checked=true}})}
f.checked=boxes().every(function(b){return b.checked})});})();</script>`;
  return h + layoutEnd();
}

async function suggestView(c: Ctx, id: number): Promise<string | Response> {
  const loai = c.q.get('loai') || 'sa_hinh', dur = c.q.get('dur') || '';
  const r = await api<any>(c, `/practice/suggest/${id}`, { query: { loai, dur: dur || undefined } });
  if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
  const d = r.data;
  let h = layoutStart(c, SLUG, 'Gợi ý lịch thực hành') + flash(c);
  h += `<div class="dtlx-qldt-card"><h2>${esc(d.student.name)} — gợi ý ${esc(d.label.toLowerCase())}</h2><p><a href="${esc(url(SLUG))}">← Danh sách chờ xếp thực hành</a> · <a href="${esc(url('hoc-vien', { action: 'xem', id }))}">Hồ sơ học viên</a></p>`;
  h += `<p><strong>Còn thiếu:</strong> ${chips(d.needs) || '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Đã đủ thực hành bắt buộc</span>'}</p><p>${d.upcoming ? `Đã xếp <strong>${d.upcoming}</strong> buổi sắp tới${d.next ? ` (gần nhất ${esc(when(d.next))})` : ''}.` : 'Chưa có buổi thực hành nào sắp tới.'}</p>`;
  h += `<form method="get" class="dtlx-qldt-inline-filter" action="${esc(url(SLUG))}"><input type="hidden" name="id" value="${id}"><label>Hạng mục <select name="loai">${ALL_CATS.map(([k, l]) => `<option value="${k}"${k === d.category ? ' selected' : ''}>${l}</option>`).join('')}</select></label> <label>Thời lượng <select name="dur">${[60, 75, 90, 120, 150, 180, 240].map((m) => `<option value="${m}"${m === d.durationMin ? ' selected' : ''}>${m / 60 % 1 ? (m / 60).toString().replace('.', ',') : m / 60} giờ</option>`).join('')}</select></label> <button class="dtlx-qldt-btn">Xem gợi ý</button></form></div>`;
  if (d.warning) h += `<div class="dtlx-qldt-card"><p class="description"><strong>${esc(d.warning)}</strong></p></div>`;
  if (d.category === 'san_tho') {
    h += `<div class="dtlx-qldt-card"><h2>Ghép vào buổi sân thô đã có (còn chỗ)</h2><p class="description">Mỗi buổi sân thô tối đa ${d.maxPerSession} học viên. ${d.sanTho ? esc(d.sanTho.text) + '.' : ''}</p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Giáo viên</th><th>Xe</th><th>Đã có</th><th></th></tr></thead><tbody>${
      (d.joins as any[]).map((j) => `<tr><td>${esc(wd(j.date))} ${esc(dmy(j.date))}</td><td>${esc(j.start)}–${esc(j.end)}</td><td>${esc(j.teacherName)}</td><td>${esc(j.plate)}</td><td>${j.members}/${d.maxPerSession} học viên</td>`
        + `<td><form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="schedule"><input type="hidden" name="studentId" value="${id}"><input type="hidden" name="category" value="san_tho"><input type="hidden" name="joinSessionId" value="${j.sessionId}"><input type="hidden" name="back" value="${esc(`${loai}|${dur}`)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm">Ghép vào buổi này</button></form></td></tr>`).join('')
      || '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có buổi sân thô nào còn chỗ trong thời gian này — mở buổi mới ở bảng dưới.</td></tr>'}</tbody></table></div></div>`;
  }
  h += `<div class="dtlx-qldt-card"><h2>${d.category === 'san_tho' ? 'Mở buổi sân thô mới' : 'Giờ còn trống'} trong ${d.days} ngày tới</h2><p class="description">Đã loại giờ thầy nghỉ / ngoài khung nhận dạy, giờ thầy, xe hoặc học viên đã có buổi, thầy hết giấy phép hoặc không dạy hạng này, xe hết hạn kiểm định / bảo hiểm / giấy phép. Ưu tiên thầy thực hành của lớp${d.needs.some((n: any) => n.loai === 'ban_dem') && d.category === 'duong_truong' ? ', giờ tối (còn thiếu giờ ban đêm)' : ''}${d.needs.some((n: any) => n.loai === 'xe_tu_dong') ? ', xe số tự động (còn thiếu giờ xe tự động)' : ''}. Khi bấm Xếp, hệ thống kiểm tra lại đầy đủ rồi mới lưu và báo học viên.</p>`;
  h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ngày</th><th>Giờ</th><th>Giáo viên</th><th>Xe</th><th></th></tr></thead><tbody>${
    (d.suggestions as any[]).map((s) => `<tr><td>${esc(wd(s.date))} ${esc(dmy(s.date))}</td><td>${esc(s.start)}–${esc(s.end)}${s.night ? ' <span class="dtlx-qldt-badge dtlx-qldt-badge-blue">buổi tối</span>' : ''}</td><td>${esc(s.teacherName)}</td><td>${esc(s.plate)}${s.auto ? ' <small>(số tự động)</small>' : ''}</td>`
      + `<td><form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="schedule"><input type="hidden" name="studentId" value="${id}"><input type="hidden" name="category" value="${esc(d.category)}"><input type="hidden" name="date" value="${esc(s.date)}"><input type="hidden" name="start" value="${esc(s.start)}"><input type="hidden" name="end" value="${esc(s.end)}"><input type="hidden" name="teacherId" value="${s.teacherId}"><input type="hidden" name="vehicleId" value="${s.vehicleId}"><input type="hidden" name="back" value="${esc(`${loai}|${dur}`)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm">Xếp buổi này</button></form></td></tr>`).join('')
    || '<tr><td colspan="5" class="dtlx-qldt-table-empty">Không tìm thấy giờ trống phù hợp. Thử đổi thời lượng, hạng mục, hoặc xếp tay trên lịch.</td></tr>'}</tbody></table></div></div>`;
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const id = Number(c.q.get('id')) || 0;
    if (c.q.get('plan') === '1') return planView(c);
    if (id) return suggestView(c, id);
    const mine = c.q.get('mine') === '1';
    const r = await api<any>(c, '/practice/queue', { query: { mine: mine ? '1' : undefined } });
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const items = r.data.items as any[];
    let h = layoutStart(c, SLUG, 'Chờ xếp thực hành') + flash(c) + ACT_CSS;
    h += `<div class="dtlx-qldt-card"><h2>Học viên chờ xếp thực hành (${items.length})</h2><p class="description">Học viên đã xong chuỗi lý thuyết và còn thiếu nội dung thực hành bắt buộc. Người chưa có buổi sắp tới nằm trên cùng. Bấm "Gợi ý" để xem giờ còn trống của thầy và xe rồi xếp một chạm.</p>
<form class="![margin:0_0_12px]" method="get" action="${esc(url(SLUG))}"><label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" name="mine" value="1"${mine ? ' checked' : ''} onchange="this.form.submit()" style="width:18px;height:18px;margin:0"> Chỉ học viên tôi phụ trách</label></form>`;
    const zt = await api<any>(c, '/zalo-tasks/count'), zPending = Number(zt.data?.pending) || 0;
    if (zPending > 0) h += `<div class="dtlx-qldt-card dtlx-qldt-note"><strong>${zPending}</strong> học viên đang chờ báo tay qua Zalo (không dùng app hoặc chọn nhận Zalo). <a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url('bao-zalo'))}">Mở danh sách báo Zalo</a></div>`;
    const ready = items.filter((s) => s.classId && !s.upcoming).length;
    if (ready) h += `<div class="dtlx-qldt-card dtlx-qldt-note"><strong>${ready}</strong> học viên đã có lớp và chưa có buổi thực hành sắp tới. <a class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm" href="${esc(url(SLUG, { plan: 1, all: 1, days: 14 }))}">Xếp tự động cho tất cả (${ready})</a> <small>Hệ thống đề xuất cả gói, bạn xem lại rồi bấm duyệt một lần.</small></div>`;
    h += `<form id="xth-plan" method="get" action="${esc(url(SLUG))}" class="dtlx-xth-plan"><input type="hidden" name="plan" value="1"><label>Xếp trong <select name="days" data-no-search>${[7, 14, 21, 30].map((n) => `<option value="${n}"${n === 14 ? ' selected' : ''}>${n} ngày tới</option>`).join('')}</select></label><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Xếp trọn gói cho học viên đã chọn</button><small>Tích chọn ở cột đầu tiên của bảng. Hệ thống đề xuất cả gói, bạn xem lại rồi mới lưu.</small></form>`;
    h += `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th><input type="checkbox" class="dtlx-xth-sel" data-xth-all aria-label="Chọn tất cả học viên"></th><th>Học viên</th><th>Lớp</th><th>Còn thiếu (bắt buộc)</th><th>Sân thô (tự chọn)</th><th>Đã xếp sắp tới</th><th>Thao tác</th></tr></thead><tbody>${
      items.map((s) => `<tr><td><input type="checkbox" class="dtlx-xth-sel" name="ids" value="${s.id}" form="xth-plan"${s.classId ? '' : ' disabled'} aria-label="Chọn ${esc(s.name)}"></td><td><a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}">${esc(s.name)}</a><br><small>${esc([s.code, 'Hạng ' + s.license, s.owner].filter(Boolean).join(' · '))}</small><br><small>Xong lý thuyết ${s.theoryEnd ? esc(dmy(s.theoryEnd)) : ''}</small></td>`
        + `<td>${s.classId ? esc(s.className) : '<span class="dtlx-qldt-badge dtlx-qldt-badge-gray">Chưa xếp lớp</span>'}</td><td>${chips(s.needs) || '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Đủ</span>'}</td><td>${sanThoCell(c, s)}</td>`
        + `<td>${s.upcoming ? `<strong>${s.upcoming}</strong> buổi<br><small>${esc(when(s.next))}</small>` : '<span class="dtlx-qldt-badge dtlx-qldt-badge-gray">Chưa có</span>'}</td>`
        + `<td><div class="dtlx-xth-acts">${s.classId ? CATS.map(([k, l]) => `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { id: s.id, loai: k }))}">Gợi ý ${esc(l.split(' (')[0].toLowerCase())}</a>`).join(' ') : `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url('hoc-vien', { action: 'sua', id: s.id }))}">Xếp lớp</a>`}
<form method="post" style="display:inline">${csrf(c)}<input type="hidden" name="do" value="remind"><input type="hidden" name="studentId" value="${s.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-dtlx-confirm="Gửi nhắc phần thực hành còn thiếu cho ${esc(s.name)}?" data-dtlx-confirm-title="Nhắc học viên" data-dtlx-confirm-button="Gửi nhắc" data-dtlx-confirm-danger="0">Nhắc học viên</button></form></div></td></tr>`).join('')
      || '<tr><td colspan="7" class="dtlx-qldt-table-empty">Không có học viên nào đang chờ xếp thực hành.</td></tr>'}</tbody></table></div></div>`;
    h += `<script>(function(){var a=document.querySelector('[data-xth-all]');if(a)a.addEventListener('change',function(){document.querySelectorAll('input[name=ids][form=xth-plan]:not(:disabled)').forEach(function(b){b.checked=a.checked})})})();</script>`;
    const cfg = (await api<any>(c, '/practice/config')).data ?? { sanThoMax: 3, sanThoDuration: 90 };
    h += `<div class="dtlx-qldt-card"><h2>Cấu hình sân thô</h2><form method="post" class="dtlx-qldt-inline-filter">${csrf(c)}<input type="hidden" name="do" value="config"><label>Tối đa học viên mỗi buổi <select name="sanThoMax"${isAdmin(c.me) ? '' : ' disabled'}>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === cfg.sanThoMax ? ' selected' : ''}>${n}</option>`).join('')}</select></label> <label>Thời lượng gợi ý <select name="sanThoDuration"${isAdmin(c.me) ? '' : ' disabled'}>${[60, 75, 90, 120].map((m) => `<option value="${m}"${m === cfg.sanThoDuration ? ' selected' : ''}>${m} phút</option>`).join('')}</select></label>${isAdmin(c.me) ? ' <button class="dtlx-qldt-btn">Lưu</button>' : ''}</form><p class="description">Sân thô là nội dung tự chọn (không tính vào điều kiện thi). Học viên có thể tự đặt giờ trên ứng dụng (ghép vào buổi còn chỗ) hoặc văn phòng xếp ở đây.</p></div>`;
    return h + layoutEnd();
  },

  async post(c, form) {
    if (!isOffice(c.me)) return redirect(url('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
    const f = (k: string) => String(form.get(k) ?? ''), id = Number(f('studentId')) || 0;
    if (f('do') === 'plan_confirm') {
      let all: any[] = []; try { all = JSON.parse(f('data')); } catch { /* dữ liệu hỏng */ }
      const picked = new Set(form.getAll('pick').map(String)), items = (Array.isArray(all) ? all : []).filter((i) => picked.has(String(i.key)));
      if (!items.length) return redirect(url(SLUG, { msg: 'Chưa chọn buổi nào để xếp.', type: 'error' }));
      const r = await api<any>(c, '/practice/plan/confirm', { body: { items } });
      if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
      const bad = (r.data.results as any[]).filter((x) => !x.ok).slice(0, 3).map((x) => x.message).join(' ');
      return redirect(url(SLUG, { msg: r.data.message + (bad ? ' Lỗi: ' + bad : ''), type: r.data.okCount ? (r.data.failCount ? 'error' : 'success') : 'error' }));
    }
    if (f('do') === 'want') {
      const r = await api<any>(c, `/practice/san-tho/${id}`, { body: { want: f('want') } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    if (f('do') === 'config') {
      const r = await api<any>(c, '/practice/config', { method: 'PUT', body: { sanThoMax: Number(f('sanThoMax')), sanThoDuration: Number(f('sanThoDuration')) } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    if (f('do') === 'remind') {
      const r = await api<any>(c, `/practice/remind/${id}`, { body: {} });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
    }
    const r = await api<any>(c, '/practice/schedule', { body: { studentId: id, category: f('category'), date: f('date'), start: f('start'), end: f('end'), teacherId: f('teacherId'), vehicleId: f('vehicleId'), joinSessionId: f('joinSessionId') } });
    const [loai, dur] = f('back').split('|');
    return redirect(url(SLUG, { id, loai: loai || undefined, dur: dur || undefined, ...(r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }) }));
  },
};
