/** Xuất dữ liệu / Sao lưu / Phiên bản – port của views/cong-cu.php. */
import { esc, url } from '../html';
import { api, apiFile, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'cong-cu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const dmyHms = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}`;

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'home', nonce = c.q.get('_wpnonce') ?? '', csrf = c.me!.csrf;
    if (action === 'export' && nonce === csrf) return apiFile(c, `/tools/csv?type=${encodeURIComponent(c.q.get('type') ?? 'students')}`);
    if (action === 'backup' && nonce === csrf) {
      const r = await api<any>(c, '/tools/backup', { method: 'POST', body: {} });
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã tạo bản sao lưu #' + r.data.id } : { msg: r.data?.message || 'Không thể tạo bản sao lưu.', type: 'error' }));
    }
    if (action === 'download' && nonce === csrf) return apiFile(c, `/tools/download/${parseInt(c.q.get('id') ?? '0', 10) || 0}`);
    if (action === 'pdf') {
      const r = await api<any[]>(c, '/tools/pdf');
      if (r.status >= 400) return redirect(url('dashboard'));
      const n = new Date(Date.now() + 7 * 3600e3), p2 = (x: number) => String(x).padStart(2, '0'), stamp = `${p2(n.getUTCDate())}/${p2(n.getUTCMonth() + 1)}/${n.getUTCFullYear()} ${p2(n.getUTCHours())}:${p2(n.getUTCMinutes())}`;
      return new Response(`<!doctype html><html><head><meta charset="utf-8"><title>Báo cáo quản lý đào tạo</title><style>body{font:14px Arial;margin:30px}h1{text-align:center}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:7px;text-align:left}@media print{button{display:none}}</style></head><body><h1>BÁO CÁO QUẢN LÝ ĐÀO TẠO</h1><p>Ngày xuất: ${esc(stamp)}</p><table><thead><tr><th>Mã hồ sơ</th><th>Học viên</th><th>Hạng</th><th>Lớp</th><th>Trạng thái</th></tr></thead><tbody>${r.data.map((s: any) => `<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.license)}</td><td>${esc(s.className)}</td><td>${esc(s.status)}</td></tr>`).join('')}</tbody></table><p><button onclick="window.print()">In / Lưu PDF</button></p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    const r = await api<any>(c, '/tools');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, admin = c.me!.role === 'admin';
    let h = layoutStart(c, SLUG, 'Xuất dữ liệu / Sao lưu / Phiên bản') + flash(c);
    h += `<div class="dtlx-qldt-dashboard-grid"><div class="dtlx-qldt-card"><h2>Xuất báo cáo</h2><div class="flex gap-[10px] flex-wrap">${[['students', 'Học viên CSV/Excel'], ['payments', 'Học phí CSV/Excel'], ['results', 'Kết quả thi CSV/Excel']].map(([k, l]) => `<a class="dtlx-qldt-btn" href="${esc(url(SLUG, { action: 'export', type: k, _wpnonce: csrf }))}">${l}</a>`).join('')}<a target="_blank" class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'pdf' }))}">Báo cáo PDF</a></div></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Sao lưu ngay</h2><p>Bản sao gồm hồ sơ, tài khoản, dữ liệu nghiệp vụ và bản scan mã hóa, kể cả hồ sơ trong thùng rác.</p><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'backup', _wpnonce: csrf }))}">Tạo bản sao lưu</a></div></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Phục hồi</h2><p>Hệ thống tạo bản sao dữ liệu hiện tại trước khi phục hồi. Hồ sơ phát sinh sau bản sao được chuyển vào thùng rác; bản sao trước phục hồi giữ lại thông tin để đối chiếu. File thiếu dữ liệu, sai ID hoặc hỏng bản scan sẽ không được phục hồi.</p><form method="post" enctype="multipart/form-data" action="${esc(url(SLUG, { action: 'restore' }))}" class="dtlx-qldt-form" data-dtlx-confirm="Phục hồi sẽ thay dữ liệu hiện tại. Bạn có chắc chắn muốn tiếp tục?" data-dtlx-confirm-title="Xác nhận phục hồi" data-dtlx-confirm-button="Phục hồi"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><div class="dtlx-qldt-field"><label>File JSON sao lưu</label><input required type="file" name="backup_file" accept=".json"></div><div class="dtlx-qldt-field"><label>Nhập PHUC-HOI để xác nhận</label><input required name="confirm_text" pattern="PHUC-HOI"></div><button class="dtlx-qldt-btn dtlx-qldt-btn-danger">Phục hồi dữ liệu</button></form></div>`;
    h += '<div class="dtlx-qldt-card"><h2>Các bản sao lưu</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>File</th><th>Thời gian</th><th>Dung lượng</th><th>Checksum</th><th></th></tr></thead><tbody>';
    for (const b of d.backups as any[]) h += `<tr><td>${esc(b.name)}</td><td>${esc(dmyHms(b.at))}</td><td>${esc(b.size)}</td><td><code>${esc(b.checksum)}…</code></td><td>${admin ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'download', id: b.id, _wpnonce: csrf }))}">Tải về</a>` : ''}</td></tr>`;
    h += '</tbody></table></div></div><div class="dtlx-qldt-card"><h2>Lịch sử phiên bản dữ liệu</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Thời gian</th><th>Module</th><th>ID</th><th>Hành động</th><th>Tài khoản</th></tr></thead><tbody>';
    for (const v of d.versions as any[]) h += `<tr><td>${esc(dmyHms(v.at))}</td><td>${esc(v.module)}</td><td>${v.id}</td><td>${esc(v.action)}</td><td>#${v.account}</td></tr>`;
    return h + '</tbody></table></div></div>' + layoutEnd();
  },
  async post(c, form) {
    if (c.q.get('action') !== 'restore') return redirect(url(SLUG));
    const fd = new FormData();
    fd.append('confirm_text', String(form.get('confirm_text') ?? ''));
    const f = form.get('backup_file'); if (f instanceof Blob) fd.append('backup_file', f, 'backup.json');
    const r = await apiForm<any>(c, '/tools/restore', fd);
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã phục hồi dữ liệu.' } : { msg: r.data?.message || 'Phục hồi thất bại.', type: 'error' }));
  },
};
