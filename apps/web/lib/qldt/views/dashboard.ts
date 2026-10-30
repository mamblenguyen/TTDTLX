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
  // TODO(Cổng học viên): views/hoc-vien-portal.php
  if (isStudent(c.me)) return layoutStart(c, 'dashboard', 'Tổng quan') + flash(c) + notPorted('Tổng quan học viên') + layoutEnd();
  const r = await api<Overview>(c, '/dashboard/overview', { query: { dt: c.q.get('dt') ?? undefined, dt_from: c.q.get('dt_from') ?? undefined, dt_to: c.q.get('dt_to') ?? undefined } });
  if (r.status !== 200) return layoutStart(c, 'dashboard', 'Tổng quan') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc((r.data as any)?.message || 'Không tải được số liệu Tổng quan.')}</div>` + layoutEnd();
  const o = r.data;
  const custom = o.revenue.preset === 'tuychon';
  let h = layoutStart(c, 'dashboard', 'Tổng quan') + flash(c);
  // TODO(Tài chính/Lịch): finance_summary (nếu có quyền thu-chi hoặc bao-cao), thẻ "Đơn cần xử lý", thẻ việc của Sắp lịch, thẻ giáo viên rảnh.
  void coQuyenModule;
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
  // TODO(Lịch/Học viên): home_tasks() – việc cần làm trên trang chủ.
  return h + layoutEnd();
}
