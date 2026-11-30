/** Nhập nhiều học viên: dán danh sách từ Excel / Google Sheet, xem trước (lỗi, trùng) rồi tạo một lượt. Kèm link biểu mẫu cho học viên tự đăng ký. */
import { esc, url, vnDatesHtml } from '../html';
import { Ctx, api, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'nhap-hoc-vien';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại danh sách rồi thử lại.';
const respond = (html: string) => new Response(vnDatesHtml(html), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const EXAMPLE = 'Họ tên\tSố điện thoại\tHạng\nNguyễn Văn A\t0912345678\tB\nTrần Thị B\t0987654321\tB';

function origin(c: Ctx): string {
  const h = c.req.headers, host = h.get('x-forwarded-host') ?? h.get('host') ?? '', proto = h.get('x-forwarded-proto') ?? 'https';
  return host ? `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}` : '';
}

function inputCard(c: Ctx, text = ''): string {
  const reg = origin(c) + url('dang-ky-hoc');
  return `<div class="dtlx-qldt-card"><h2>Nhập nhiều học viên</h2>
<p class="description">Dán danh sách từ Excel hoặc Google Sheet (mỗi dòng một học viên). Cột theo thứ tự <strong>Họ tên, Số điện thoại, Hạng</strong>; có thể thêm CCCD, Email, Ghi chú. Nếu dòng đầu là tiêu đề cột thì hệ thống tự nhận. Tối đa 200 dòng mỗi lần.</p>
<form method="post" class="dtlx-qldt-form">${csrf(c)}<input type="hidden" name="act" value="preview">
<textarea name="text" rows="10" class="!w-full" placeholder="${esc(EXAMPLE)}" required>${esc(text)}</textarea>
<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xem trước</button></div></form></div>
<div class="dtlx-qldt-card"><h2>Link cho học viên tự đăng ký</h2>
<p class="description">Gửi link này cho học viên (Zalo, Facebook, mã QR…). Học viên điền họ tên và số điện thoại; hồ sơ vào mục <em>Mới tiếp nhận</em> và văn phòng được báo ngay. Số điện thoại có sẵn trong hồ sơ nên liên kết Zalo khớp tự động.</p>
<p><input type="text" readonly value="${esc(reg)}" class="!w-full" onclick="this.select()" aria-label="Link đăng ký"></p>
<p><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('dang-ky-hoc'))}" target="_blank" rel="noopener">Mở thử biểu mẫu</a></p></div>`;
}

export const view: View = {
  async get(c) {
    if (!isOffice(c.me)) return redirect(url('dashboard'));
    return layoutStart(c, SLUG, 'Nhập nhiều học viên') + flash(c) + inputCard(c) + layoutEnd();
  },
  async post(c, form) {
    if (!isOffice(c.me)) return redirect(url('dashboard'));
    const act = String(form.get('act') ?? ''), text = String(form.get('text') ?? '');
    if (act === 'preview') {
      const r = await api<any>(c, '/students-import/preview', { method: 'POST', body: { text } });
      if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
      const d = r.data, rows: any[] = d.rows;
      let h = layoutStart(c, SLUG, 'Nhập nhiều học viên') + flash(c);
      h += `<div class="dtlx-qldt-card"><h2>Xem trước: ${rows.length} dòng</h2><p><span class="dtlx-qldt-badge-green [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${d.ok} tạo được</span> <span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${d.dup} trùng hồ sơ đã có</span> <span class="dtlx-qldt-badge-red [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${d.bad} có lỗi</span>${d.truncated ? ` · <strong>Chỉ đọc ${d.max} dòng đầu.</strong>` : ''}</p>`;
      h += `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Dòng</th><th>Họ tên</th><th>Số điện thoại</th><th>Hạng</th><th>Kết quả</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${x.line}</td><td>${esc(x.name)}</td><td>${esc(x.phone)}</td><td>${esc(x.license)}</td><td>${x.errors.length ? `<span class="dtlx-qldt-badge-red [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(x.errors.join('; '))}</span>` : x.dup ? `<span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(x.dup)} — bỏ qua</span>` : '<span class="dtlx-qldt-badge-green [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Tạo mới</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
      if (d.ok) h += `<form method="post" class="dtlx-qldt-card dtlx-qldt-form">${csrf(c)}<input type="hidden" name="act" value="commit"><input type="hidden" name="text" value="${esc(text)}">
<label class="!flex !items-center !gap-[8px] !cursor-pointer"><input type="checkbox" name="start" value="1" class="!h-[18px] !w-[18px]"> Cho vào học ngay (coi như hồ sơ đã đủ; chỉ áp dụng cho dòng có số điện thoại và hạng)</label>
<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-dtlx-confirm="Tạo ${d.ok} học viên từ danh sách này?" data-dtlx-confirm-title="Nhập học viên" data-dtlx-confirm-button="Tạo ${d.ok} học viên" data-dtlx-confirm-danger="0">Tạo ${d.ok} học viên</button> <a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">Làm lại</a></div></form>`;
      else h += `<div class="dtlx-qldt-card"><p class="[margin:0] [padding:28px] text-center [border:1px_dashed_#dce3ef] [border-radius:10px] [color:#7e8999] [background:#fff]">Không có dòng nào tạo được. Sửa danh sách rồi xem trước lại.</p><p><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">Làm lại</a></p></div>`;
      return respond(h + layoutEnd());
    }
    if (act === 'commit') {
      const r = await api<any>(c, '/students-import/commit', { method: 'POST', body: { text, start: form.get('start') === '1' } });
      if (r.status >= 400) return redirect(url(SLUG, { msg: fail(r), type: 'error' }));
      const d = r.data, bad = (d.results as any[]).filter((x) => !x.ok);
      if (!bad.length) return redirect(url('hoc-vien', { msg: d.message }));
      let h = layoutStart(c, SLUG, 'Nhập nhiều học viên') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--${d.created ? 'success' : 'error'}">${esc(d.message)}</div>`;
      h += `<div class="dtlx-qldt-card"><h2>Dòng chưa tạo (${bad.length})</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Dòng</th><th>Họ tên</th><th>Lý do</th></tr></thead><tbody>${bad.map((x) => `<tr><td>${x.line}</td><td>${esc(x.name)}</td><td>${esc(x.message)}</td></tr>`).join('')}</tbody></table></div><p><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">Về danh sách học viên</a></p></div>`;
      return respond(h + layoutEnd());
    }
    return redirect(url(SLUG, { msg: 'Yêu cầu không hợp lệ.', type: 'error' }));
  },
};
