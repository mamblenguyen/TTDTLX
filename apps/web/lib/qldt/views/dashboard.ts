/** views/dashboard.php – Tổng quan của nhân viên. (Cổng học viên: views/hoc-vien-portal.php, làm ở bước Cổng học viên.) */
import { dmy, esc, jsonAttr, numberFormat, url } from '../html';
import { Ctx, api, coQuyenModule, isStudent } from '../session';
import { flash, layoutEnd, layoutStart, notPorted } from '../layout';

interface Overview {
  counts: { students: number; classesOpen: number; classesAll: number; teachers: number };
  exam: { total: number; passed: number; rate: number };
  revenue: { labels: string[]; values: number[]; total: number; byDay: boolean; from: string; to: string; preset: string; presets: Record<string, string> };
  statusChart: Record<string, number>;
  openClasses: { id: number; name: string; licenseClass: string; teacher: string; studentCount: number; capacity: number; startDate: string }[];
}

export async function get(c: Ctx): Promise<string> {
  if (isStudent(c.me)) { const r = await (await import('./hoc-vien-portal')).portal(c); return r as any; }
  const r = await api<Overview>(c, '/dashboard/overview', { query: { dt: c.q.get('dt') ?? undefined, dt_from: c.q.get('dt_from') ?? undefined, dt_to: c.q.get('dt_to') ?? undefined } });
  if (r.status !== 200) return layoutStart(c, 'dashboard', 'Tổng quan') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc((r.data as any)?.message || 'Không tải được số liệu Tổng quan.')}</div>` + layoutEnd();
  const o = r.data;
  const custom = o.revenue.preset === 'tuychon';
  let h = layoutStart(c, 'dashboard', 'Tổng quan') + flash(c);
  const ex = (await api<any>(c, "/dashboard/extras")).data;
  h += financeSummary(ex.finance) + pendingCard(c, ex.pending) + todoCard(ex.todo) + idleCard(ex.idle);
  h += `<div class="dtlx-qldt-card dtlx-qldt-note">
<strong>Căn cứ cấu hình nghiệp vụ:</strong>
Luật Trật tự, an toàn giao thông đường bộ 2024; Nghị định 94/2026/NĐ-CP; Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD); Thông tư 108/2026/TT-BCA về sát hạch.
Chỉ tiêu giờ, km và mô phỏng được lưu riêng theo từng lớp để quản trị viên cập nhật đúng hạng và thời điểm áp dụng;
hệ thống không tự coi giá trị mặc định là căn cứ pháp lý.
</div>

<div class="dtlx-qldt-stats">
<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${o.counts.students}</div><div class="dtlx-qldt-stat-label">Tổng học viên</div></div>
<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${o.counts.classesOpen} / ${o.counts.classesAll}</div><div class="dtlx-qldt-stat-label">Lớp đang mở / Tổng số lớp</div></div>
<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${o.counts.teachers}</div><div class="dtlx-qldt-stat-label">Giảng viên</div></div>
<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${o.exam.rate}%</div><div class="dtlx-qldt-stat-label">Tỷ lệ đạt sát hạch (${o.exam.total} lượt)</div></div>
</div>

<div class="dtlx-qldt-dashboard-grid">
<section class="dtlx-qldt-card dtlx-qldt-chart-card">
<div class="dtlx-qldt-card-heading">
<div>
<h2>Doanh thu học phí</h2>
<p>${esc(`${dmy(o.revenue.from)} – ${dmy(o.revenue.to)} · ${o.revenue.byDay ? 'theo ngày' : 'theo tháng'} · Tổng ${numberFormat(o.revenue.total)} VNĐ`)}</p>
</div><a href="${esc(url('hoc-phi'))}">Xem công nợ</a>
</div>
<form method="get" class="dtlx-revenue-filter" id="dtlx-revenue-filter">
<div class="dtlx-qldt-field"><label for="dtlx-dt">Khoảng thời gian</label><select name="dt" id="dtlx-dt">${Object.entries(o.revenue.presets).map(([k, label]) => `<option value="${esc(k)}"${o.revenue.preset === k ? " selected='selected'" : ''}>${esc(label)}</option>`).join('')}</select></div>
<div class="dtlx-qldt-field dtlx-revenue-custom"${custom ? '' : ' hidden'}><label for="dtlx-dt-from">Từ ngày</label><input type="date" id="dtlx-dt-from" name="dt_from" value="${esc(o.revenue.from)}"></div>
<div class="dtlx-qldt-field dtlx-revenue-custom"${custom ? '' : ' hidden'}><label for="dtlx-dt-to">Đến ngày</label><input type="date" id="dtlx-dt-to" name="dt_to" value="${esc(o.revenue.to)}"></div>
<button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-revenue-custom"${custom ? '' : ' hidden'}>Xem</button>
</form>
<script>(function(){var f=document.getElementById('dtlx-revenue-filter');if(!f)return;var s=f.elements.dt;s.addEventListener('change',function(){if(s.value==='tuychon'){f.querySelectorAll('.dtlx-revenue-custom').forEach(function(n){n.hidden=false;});}else{f.submit();}});})();</script>
<div class="dtlx-qldt-chart-wrap">
<canvas
data-dtlx-chart
data-labels="${jsonAttr(o.revenue.labels)}"
data-values="${jsonAttr(o.revenue.values)}">
</canvas>
</div>
</section>
<section class="dtlx-qldt-card dtlx-qldt-chart-card">
<div class="dtlx-qldt-card-heading">
<div>
<h2>Trạng thái học viên</h2>
<p>Phân bố hồ sơ hiện tại</p>
</div><a href="${esc(url('hoc-vien'))}">Xem học viên</a>
</div>
<div class="dtlx-qldt-chart-wrap"><canvas data-dtlx-chart data-labels="${jsonAttr(['Đang học', 'Bảo lưu', 'Chờ thi', 'Đã đạt', 'Đã cấp'])}" data-values="${jsonAttr(Object.values(o.statusChart))}"></canvas></div>
</section>
</div>

<div class="dtlx-qldt-card">
<h2>Lớp học đang mở</h2>
<div class="dtlx-qldt-table-wrap">
<table class="dtlx-qldt-table">
<thead>
<tr>
<th>Tên lớp</th>
<th>Hạng đào tạo</th>
<th>Giáo viên phụ trách</th>
<th>Sĩ số</th>
<th>Khai giảng</th>
</tr>
</thead>
<tbody>
`;
  if (o.openClasses.length) for (const l of o.openClasses) h += `<tr><td>${esc(l.name)}</td><td>${esc(l.licenseClass)}</td><td>${esc(l.teacher || '—')}</td><td>${l.studentCount} / ${l.capacity}</td><td>${esc(l.startDate ? dmy(l.startDate) : '—')}</td></tr>\n`;
  else h += '<tr><td colspan="5" class="dtlx-qldt-table-empty">Chưa có lớp nào đang mở.</td></tr>\n';
  h += `</tbody>
</table>
</div>
</div>
`;
  return h + homeTasks(ex) + layoutEnd();
}

/* ---------------- Các thẻ phụ của Tổng quan ---------------- */
const countBadge = (n: number) => (n > 0 ? ` <span class="dtlx-qldt-count" aria-label="${n} đơn cần xử lý">${n > 99 ? '99+' : n}</span>` : '');
const ymd = (s: string) => dmy(s);

/** finance_summary: thẻ Thu chi (JS gốc thu gọn thành nút "Thu chi từ … đến …"). */
function financeSummary(f: any): string {
  if (!f) return '';
  const stat = (k: string, label: string) => `<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${esc(numberFormat(f[k]))}</div><div class="dtlx-qldt-stat-label">${label} (VNĐ)</div></div>`;
  return `<div class="dtlx-qldt-card"><h2>Thu chi từ ${esc(f.from)} đến ${esc(f.to)}</h2>
    <form method="get" class="dtlx-qldt-form"><div class="dtlx-qldt-field-row">
    <div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" name="from" required value="${esc(f.from)}"></div>
    <div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="to" required value="${esc(f.to)}"></div>
    </div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Xem báo cáo</button></form>
    <div class="dtlx-qldt-stats">${stat('income', 'Tổng thu')}${stat('expense', 'Tổng chi')}${stat('net', 'Chênh lệch thu chi')}
    </div>
    <p>Thu học phí: ${esc(numberFormat(f.tuition))}; thu khác: ${esc(numberFormat(f.other_income))}; chi xe: ${esc(numberFormat(f.vehicle))}; chi khác: ${esc(numberFormat(f.other_expense))} VNĐ.</p>
    <p>Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p></div>
`;
}

/** flow_pending_card */
function pendingCard(c: Ctx, p: any): string {
  if (isStudent(c.me)) return '';
  let h = `<div class="dtlx-qldt-card dtlx-qldt-pending-card"><h2>Đơn cần xử lý${countBadge(p.total)}</h2>`;
  if (!p.total) return h + '<p>Hiện không có đơn nào đang chờ bạn.</p></div>';
  h += '<ul class="dtlx-qldt-pending-list">' + (p.items as any[]).map((i) => `<li><a href="${esc(url(i.page))}"><strong>#${i.id} · ${esc(i.student)}</strong> — ${esc(i.text)}</a></li>`).join('') + '</ul>';
  if (p.total > p.items.length) h += `<p>Và ${p.total - p.items.length} đơn khác.</p>`;
  if (p['lich-nghiep-vu']) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('lich-nghiep-vu'))}">Duyệt đơn (${p['lich-nghiep-vu']})</a> `;
  if (p['dang-ky-lich']) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('dang-ky-lich'))}">Duyệt đăng ký lịch học (${p['dang-ky-lich']})</a> `;
  if (p['yeu-cau']) h += `<a class="dtlx-qldt-btn" href="${esc(url('yeu-cau'))}">Xác nhận thanh toán (${p['yeu-cau']})</a> `;
  if (p['xin-nghi']) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('xin-nghi') + '#xu-ly-nghi')}">Xử lý giáo viên nghỉ (${p['xin-nghi']})</a> `;
  if (p['giao-vien-nghiep-vu']) h += `<a class="dtlx-qldt-btn" href="${esc(url('giao-vien-nghiep-vu') + '#xu-ly-nghi')}">Xử lý xin nghỉ (${p['giao-vien-nghiep-vu']})</a>`;
  return h + '</div>\n';
}

/** scheduler_todo_card (chỉ Sắp lịch) */
function todoCard(t: any): string {
  if (!t) return '';
  const count = t.schedule.length + t.files.length, link = (id: number) => url('hoc-vien', { action: 'xem', id });
  let h = `<div class="dtlx-qldt-card dtlx-qldt-pending-card"><h2>Việc cần làm của tôi${countBadge(count)}</h2><p>Bạn đang phụ trách <strong>${t.mine}</strong> học viên.</p>`;
  if (!count) h += '<p>Không có việc nào cần xử lý. Học viên của bạn đã được xếp đủ lịch theo tiến độ.</p>';
  if (t.schedule.length) {
    h += `<h3>Cần xếp thêm lịch thực hành (${t.schedule.length})</h3><ul class="dtlx-qldt-pending-list">${(t.schedule as any[]).slice(0, 12).map((s) => `<li><a href="${esc(link(s.id))}"><strong>${esc(s.name)}</strong></a> — ${esc(s.need.join(' · '))}</li>`).join('')}</ul>`;
    if (t.schedule.length > 12) h += `<p>Và ${t.schedule.length - 12} học viên khác.</p>`;
  }
  if (t.files.length) {
    h += `<h3>Hồ sơ chờ hoàn thiện hoặc duyệt (${t.files.length})</h3><ul class="dtlx-qldt-pending-list">${(t.files as any[]).slice(0, 12).map((f) => `<li><a href="${esc(link(f.id))}"><strong>${esc(f.name)}</strong></a> — ${esc(f.status)}</li>`).join('')}</ul>`;
  }
  return h + `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('lich-tong'))}">Mở lịch tổng để xếp lịch</a> <a class="dtlx-qldt-btn" href="${esc(url('hoc-vien', { owner: 'me' }))}">Học viên của tôi</a></div>
`;
}

/** load_idle_card (chỉ admin) */
function idleCard(i: any): string {
  if (!i) return '';
  const range = `${dmy(i.from).slice(0, 5)}–${dmy(i.to)}`;
  let h = `<div class="dtlx-qldt-card"><h2>Giáo viên chưa có giờ dạy tuần này${countBadge(i.idle.length)}</h2>`;
  if (!i.teachers) h += '<p>Chưa có giáo viên nào.</p>';
  else if (!i.idle.length) h += `<p>Tất cả giáo viên đều đã có giờ dạy trong tuần (${esc(range)}).</p>`;
  else h += `<p>Tuần ${esc(range)}:</p><ul class="dtlx-qldt-pending-list">${(i.idle as any[]).slice(0, 8).map((t) => `<li><a href="${esc(url('gio-day', { gv: t.id }))}">${esc(t.fullName)}</a></li>`).join('')}</ul>`;
  return h + `<a class="dtlx-qldt-btn" href="${esc(url('gio-day'))}">Xem giờ dạy giáo viên</a></div>\n`;
}

/** home_tasks: "Việc cần làm" + "Lịch và điểm danh cần theo dõi" */
function homeTasks(ex: any): string {
  let h = '';
  const parts: string[] = [];
  for (const t of ex.tasks as any[]) parts.push(t.kind === 'don'
    ? `<div><p><strong>${t.n} đơn chờ</strong> · ${esc(t.label)}</p><a class="dtlx-qldt-btn" href="${esc(url(t.page))}">Mở danh sách xử lý</a></div>`
    : `<div><p><strong>${t.n}</strong> · ${esc(t.label)}</p><a class="dtlx-qldt-btn" href="${esc(url(t.page))}">Mở danh sách</a></div>`);
  if (ex.late?.count > 0) parts.push(`<div><p><strong>${ex.late.count} hồ sơ có học phí quá hạn</strong> · ${esc(numberFormat(ex.late.amount))} VNĐ</p><a class="dtlx-qldt-btn" href="${esc(url('hoc-phi'))}">Kiểm tra học phí / công nợ</a></div>`);
  if (parts.length) h += `<div class="dtlx-qldt-card"><h2>Việc cần làm</h2><div class="dtlx-qldt-field-row">${parts.join('')}</div></div>\n`;
  const w = ex.watch;
  if (w) {
    h += '<div class="dtlx-qldt-card"><h2>Lịch và điểm danh cần theo dõi</h2>';
    for (const [label, items] of [['Buổi sắp tới trong 7 ngày', w.upcoming], ['Buổi đã kết thúc, chưa điểm danh trong 30 ngày', w.missing]] as [string, any[]][]) {
      if (!items.length) continue;
      h += `<h3>${label} (${items.length})</h3>`;
      for (const i of items.slice(0, 10)) h += `<p><a href="${esc(url('lich-nghiep-vu', { session_id: i.id }))}">${esc(i.text)}</a></p>`;
      if (items.length > 10) h += '<p>Hiển thị 10 buổi đầu. Mở Lịch học / Điểm danh để xem thêm.</p>';
    }
    h += '</div>\n';
  }
  return h;
}
void ymd;
