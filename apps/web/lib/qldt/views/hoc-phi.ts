/** Học phí / Công nợ – port của views/hoc-phi.php + payment_fields (payment-options.php). */
import { esc, numberFormat, url, dmy } from '../html';
import { isHiddenPage } from '../menu-data';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';
import { receiptBackLinks, receiptHtml } from './phieu-thu';

const SLUG = 'hoc-phi';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const printPage = (c: Ctx, p: any, flashMsg?: string, from?: string) => new Response(receiptHtml(p, { unit: c.siteName, words: p.words, back: receiptBackLinks(from === 'hoc-vien' ? 'hoc-vien' : 'hoc-phi'), flash: flashMsg }), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const jsonScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

/** Phần "Chọn khoản thanh toán" + script (giữ nguyên hành vi của bản gốc, danh sách lựa chọn là mảng cặp để giữ thứ tự). */
export function paymentFields(options: Record<string, [string, any][]>, selected: number, amountName = 'so_tien'): string {
  return `<div class="dtlx-qldt-card" id="dtlx-payment-choice"><h3>Chọn khoản thanh toán</h3><p>Học phí được phân bổ theo hạn đóng, từ đợt còn thiếu sớm nhất. Đóng vượt một đợt sẽ trừ tiếp vào đợt sau. Phí khác được thu riêng.</p><div class="dtlx-qldt-field"><label for="dtlx-payment-target">Khoản cần đóng</label><select required id="dtlx-payment-target" name="payment_target"></select></div><div class="dtlx-qldt-field"><label for="dtlx-payment-mode">Cách đóng</label><select id="dtlx-payment-mode" name="payment_mode"><option value="full">Đóng đủ phần đã chọn</option><option value="half">Đóng một nửa phần đã chọn</option><option value="custom">Nhập số tiền khác</option></select></div><input type="hidden" name="payment_revision" id="dtlx-payment-revision"><p id="dtlx-payment-preview" role="status" aria-live="polite"></p><noscript>Vui lòng bật JavaScript để chọn khoản thanh toán và xem số tiền.</noscript></div>
<script>(function(){function init(){
  var data=${jsonScript(options)},fixed=${selected | 0},form=document.getElementById('dtlx-payment-choice').closest('form'),student=form.querySelector('[name="hoc_vien_id"]'),target=form.querySelector('#dtlx-payment-target'),mode=form.querySelector('#dtlx-payment-mode'),amount=form.querySelector('[name="${amountName}"]'),revision=form.querySelector('#dtlx-payment-revision'),preview=form.querySelector('#dtlx-payment-preview');
  function list(){return data[student?student.value:fixed]||[];}
  function find(k){var l=list();for(var i=0;i<l.length;i++)if(l[i][0]===k)return l[i][1];return null;}
  function show(reset){
    var o=find(target.value);amount.setCustomValidity('');
    if(!o){amount.value='';amount.readOnly=true;revision.value='';preview.textContent='Chọn học viên còn công nợ để thanh toán.';target.setCustomValidity('Chưa có khoản phải đóng.');return;}
    target.setCustomValidity('');revision.value=o.revision;amount.min='1';amount.step='1';var limit=mode.value==='custom'?(o.limit||o.remaining):o.remaining;amount.max=String(limit);amount.readOnly=mode.value!=='custom';
    if(mode.value==='full')amount.value=String(o.remaining);else if(mode.value==='half')amount.value=String(Math.ceil(o.remaining/2));else if(reset)amount.value='';
    var value=Number(amount.value),valid=amount.value!==''&&Number.isSafeInteger(value)&&value>0&&value<=limit;
    preview.textContent=o.label+' — còn '+o.remaining.toLocaleString('vi-VN')+' VNĐ. '+(valid?'Lần này đóng '+value.toLocaleString('vi-VN')+' VNĐ; phần đã chọn còn '+Math.max(0,o.remaining-value).toLocaleString('vi-VN')+' VNĐ.':'Nhập số tiền nguyên dương không vượt khoản còn thiếu.')+(o.kind==='tuition'?' Tiền được trừ theo thứ tự hạn đóng.':' Khoản này không cộng vào học phí.');
    if(valid&&o.kind==='tuition'){
      var left=value,parts=[],schedule=(find('tuition')||{}).schedule||[];
      schedule.forEach(function(row,i){var allocated=Math.min(left,row.remaining);if(allocated>0){parts.push('Đợt '+(i+1)+': '+allocated.toLocaleString('vi-VN')+' VNĐ (còn '+(row.remaining-allocated).toLocaleString('vi-VN')+' VNĐ)');left-=allocated;}});
      if(parts.length)preview.textContent+=' Phân bổ: '+parts.join('; ')+'.';preview.textContent+=' Tổng học phí còn nợ sau lần này: '+Math.max(0,(o.limit||o.remaining)-value).toLocaleString('vi-VN')+' VNĐ.';
    }
    if(!valid)amount.setCustomValidity('Kiểm tra số tiền thanh toán.');
  }
  function load(){target.replaceChildren();list().forEach(function(p){var o=p[1],el=document.createElement('option');el.value=p[0];el.textContent=o.label+' — '+o.remaining.toLocaleString('vi-VN')+' VNĐ';target.appendChild(el);});show(true);}
  if(student)student.addEventListener('change',load);target.addEventListener('change',function(){show(true);});mode.addEventListener('change',function(){show(true);});amount.addEventListener('input',function(){show(false);});load();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();</script>`;
}

const HAN_LABEL: Record<string, string> = { overdue: 'Quá hạn', soon: 'Sắp đến hạn', later: 'Chưa đến hạn', undated: 'Chưa định ngày', noschedule: 'Chưa lập lịch', extra: 'Chỉ nợ phí khác' };
const LICENSES = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];

async function listPage(c: Ctx): Promise<string | Response> {
  const keep = ['q', 'hang', 'lop', 'han', 'tu', 'sx', 'pg', 's', 'tu_ngay', 'den_ngay', 'ht', 'loai', 'nguoi', 'paged'];
  const query: Record<string, string | undefined> = {};
  for (const k of keep) query[k] = c.q.get(k) ?? undefined;
  const r = await api<any>(c, '/hoc-phi', { query });
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, admin = c.me!.role === 'admin', S = d.summary;
  const val = (k: string) => c.q.get(k) ?? '';
  const opt = (v: string, label: string, cur: string) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  const pager = (total: number, page: number, key: string) => {
    const pages = Math.ceil(total / d.debtLimit);
    if (pages <= 1) return '';
    const args = (n: number) => { const o: Record<string, string> = {}; for (const k of keep) { const v = c.q.get(k); if (v) o[k] = v; } o[key] = String(n); return o; };
    let h = '<div class="dtlx-qldt-pagination">';
    for (let i = 1; i <= pages; i++) h += `<a class="${i === page ? 'is-active' : ''}" href="${esc(url(SLUG, args(i)))}">${i}</a>`;
    return h + '</div>';
  };
  const cell = (label: string, value: string, danger = false) => `<div class="dtlx-qldt-stat"><div class="dtlx-qldt-stat-label">${esc(label)}</div><div class="dtlx-qldt-stat-value${danger ? ' dtlx-qldt-text-danger' : ''}">${esc(value)}</div></div>`;
  let h = layoutStart(c, SLUG, 'Học phí / Công nợ') + flash(c);
  h += `<div class="dtlx-qldt-toolbar"><span></span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'thu-tien' }))}">+ Thu tiền</a></div>`;
  h += `<style>.dtlx-debt-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:14px}.dtlx-debt-stats .dtlx-qldt-stat{background:#fff;border:1px solid #dfe3ee;border-radius:8px;padding:10px 12px}.dtlx-qldt-stat-label{font-size:12px;color:#666}.dtlx-qldt-stat-value{font-size:19px;font-weight:700}.dtlx-bar{height:6px;background:#e5e8f0;border-radius:3px;margin-top:3px;overflow:hidden}.dtlx-bar>i{display:block;height:100%;background:#2d7a46}.dtlx-clip{display:inline-block;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}.dtlx-badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;background:#e9edf7}.dtlx-badge.overdue{background:#fde3e3;color:#b32d2e}.dtlx-badge.soon{background:#fff1d6;color:#8a5a00}.dtlx-badge.later,.dtlx-badge.undated{background:#e7f1ff;color:#1c4f9c}.dtlx-badge.extra{background:#eee}.dtlx-tag{background:#e0f3e7;color:#1d6b3a;font-size:11px;padding:0 6px;border-radius:8px;margin-left:4px}@media(max-width:900px){.dtlx-debt-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}</style>`;
  h += `<div class="dtlx-debt-stats">${cell('Hồ sơ còn nợ', numberFormat(S.count))}${cell('Tổng còn nợ học phí', numberFormat(S.debt) + ' đ', S.debt > 0)}${cell('Quá hạn (số hồ sơ)', numberFormat(S.overdueCount), S.overdueCount > 0)}${cell('Còn nợ phí khác', numberFormat(S.extraDebt) + ' đ')}${cell('Đã thu trong tháng', numberFormat(S.monthPaid) + ' đ')}</div>`;
  // ----- danh sách còn nợ -----
  h += `<div class="dtlx-qldt-card"><h2>Danh sách còn nợ</h2><form method="get" class="dtlx-qldt-inline-filter" style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><input type="text" name="q" value="${esc(val('q'))}" placeholder="Tên, mã hồ sơ, SĐT, CCCD">`
    + `<select name="hang">${opt('', 'Tất cả hạng', val('hang'))}${LICENSES.map((x) => opt(x, x, val('hang'))).join('')}</select>`
    + `<select name="lop">${opt('', 'Tất cả lớp', val('lop'))}${(d.classes as any[]).map((x) => opt(String(x.id), x.name, val('lop'))).join('')}</select>`
    + `<select name="han">${opt('', 'Mọi tình trạng hạn', val('han'))}${Object.entries(HAN_LABEL).map(([k, v]) => opt(k, k === 'soon' ? 'Sắp đến hạn (≤ 7 ngày)' : v, val('han'))).join('')}</select>`
    + `<input type="number" min="0" step="1" name="tu" value="${esc(val('tu'))}" placeholder="Nợ từ (VNĐ)" style="width:130px">`
    + `<select name="sx">${[['debt', 'Nợ nhiều nhất'], ['late', 'Quá hạn lâu nhất'], ['name', 'Tên A–Z'], ['newest', 'Hồ sơ mới nhất']].map(([k, v]) => opt(k, v, val('sx') || 'debt')).join('')}</select>`
    + `<button class="dtlx-qldt-btn">Lọc</button><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Xoá lọc</a><span>${numberFormat(d.debtTotal)} hồ sơ</span></form>`;
  h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Hạng / Lớp</th><th>Tổng học phí</th><th>Đã thu</th><th>Còn nợ</th><th>Tình trạng hạn</th><th>Thu gần nhất</th><th>Nợ phí khác</th><th></th></tr></thead><tbody>';
  for (const s of d.debts as any[]) {
    const pct = s.total > 0 ? Math.min(100, Math.round((s.paid / s.total) * 100)) : 0;
    const due = s.status === 'overdue' ? `Trễ ${numberFormat(s.lateDays)} ngày · ${numberFormat(s.overdue)} đ` : s.status === 'soon' || s.status === 'later' ? `Hạn ${dmy(s.nextDue)} · ${numberFormat(s.nextAmount)} đ` : s.status === 'undated' ? `Chưa định ngày · ${numberFormat(s.nextAmount)} đ` : s.status === 'noschedule' ? 'Chưa có lịch đóng' : '';
    h += `<tr><td><a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}"><strong>${esc(s.name)}</strong></a><br><small>${esc([s.code, s.phone].filter(Boolean).join(' · '))}</small></td><td>${esc([s.license, s.className].filter(Boolean).join(' / ') || '—')}</td><td>${numberFormat(s.total)}</td><td>${numberFormat(s.paid)} <div class="dtlx-bar"><i style="width:${pct}%"></i></div><small>${pct}%</small></td><td class="dtlx-qldt-text-danger"><strong>${numberFormat(s.debt)}</strong></td><td><span class="dtlx-badge ${esc(s.status)}">${esc(HAN_LABEL[s.status] ?? '')}</span>${due ? `<br><small>${esc(due)}</small>` : ''}</td><td>${esc(s.lastPaid ? dmy(s.lastPaid) : '—')}</td><td>${s.extra ? numberFormat(s.extra) : '—'}</td><td><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'thu-tien', hoc_vien_id: s.id }))}">Thu tiền</a><form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'nhac-no', id: s.id }))}" data-dtlx-confirm="Gửi nhắc nợ cho học viên này (Zalo / Thư điện tử nếu đã bật)?" data-dtlx-confirm-title="Nhắc nợ" data-dtlx-confirm-button="Gửi nhắc nợ"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm">Nhắc nợ</button></form></td></tr>`;
  }
  if (!d.debts.length) h += '<tr><td colspan="9" class="dtlx-qldt-table-empty">Không có công nợ.</td></tr>';
  h += '</tbody></table></div>' + pager(d.debtTotal, d.debtPage, 'pg') + '</div>';
  // ----- lịch sử thu tiền -----
  h += `<div class="dtlx-qldt-card"><h2>Lịch sử thu tiền</h2><form method="get" class="dtlx-qldt-inline-filter" style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><input type="hidden" name="dtlx_qldt" value="hoc-phi"><input type="text" name="s" value="${esc(d.search)}" placeholder="Số phiếu, tên, mã hồ sơ, SĐT, nội dung phụ phí">`
    + `<label>Từ <input type="date" name="tu_ngay" value="${esc(val('tu_ngay'))}"></label><label>đến <input type="date" name="den_ngay" value="${esc(val('den_ngay'))}"></label>`
    + `<select name="ht">${opt('', 'Mọi hình thức', val('ht'))}${['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((x) => opt(x, x, val('ht'))).join('')}</select>`
    + `<select name="loai">${[['', 'Học phí + phụ phí'], ['tuition', 'Chỉ học phí'], ['extra', 'Chỉ phụ phí']].map(([k, v]) => opt(k, v, val('loai'))).join('')}</select>`
    + `<select name="nguoi">${opt('', 'Mọi người thu', val('nguoi'))}${(d.collectors as any[]).map((x) => opt(String(x.id), x.name, val('nguoi'))).join('')}</select>`
    + `<button class="dtlx-qldt-btn">Lọc</button>`;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  h += `<a class="dtlx-qldt-btn" href="${esc(url(SLUG, { tu_ngay: today.slice(0, 8) + '01', den_ngay: today }))}">Tháng này</a><a class="dtlx-qldt-btn" href="${esc(url(SLUG, { tu_ngay: today, den_ngay: today }))}">Hôm nay</a><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Xoá lọc</a></form>`;
  h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Phiếu</th><th>Ngày</th><th>Học viên</th><th>Hạng / Lớp</th><th>Số tiền</th><th>Hình thức</th><th>Nội dung</th><th>Người thu</th><th></th></tr></thead><tbody>';
  for (const p of d.receipts as any[]) {
    const extra = p.kind === 'extra';
    const actions = `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: extra ? 'in-phu-phi' : 'in-phieu', id: p.id }))}">In phiếu thu</a>`
      + (!extra ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'bien-lai', id: p.id }))}">Biên lai</a>` : '')
      + (!extra && admin && p.amount > 0 ? `${isHiddenPage('dieu-chinh-dao-tao') ? '' : `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'dieu-chinh', id: p.id }))}">Điều chỉnh</a>`}<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" style="color:#b32d2e" href="${esc(url(SLUG, { action: 'xoa-phieu', id: p.id }))}">Xóa</a>` : '');
    h += `<tr><td>${esc(p.code)}${extra ? '<span class="dtlx-tag">Phụ phí</span>' : ''}</td><td>${esc(p.date ? dmy(p.date) : '—')}</td><td>${esc(p.student)}<br><small>${esc([p.studentCode, p.phone].filter(Boolean).join(' · '))}</small></td><td>${esc([p.license, p.className].filter(Boolean).join(' / ') || '—')}</td><td>${numberFormat(p.amount)}</td><td>${esc(p.method)}</td><td><span class="dtlx-clip" title="${esc(p.content)}">${esc(p.content || '—')}</span></td><td>${esc(p.collector)}</td><td class="dtlx-qldt-row-actions">${actions}</td></tr>`;
  }
  if (!d.receipts.length) h += '<tr><td colspan="9" class="dtlx-qldt-table-empty">Chưa có phiếu thu nào.</td></tr>';
  h += `</tbody></table></div><p><strong>${numberFormat(d.total)} phiếu thu · Tổng thu theo bộ lọc: ${numberFormat(d.sum)} đ</strong></p>`;
  h += pager(d.total, d.page, 'paged');
  return h + '</div>' + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    const back = (msg: string) => redirect(url(SLUG, { msg, type: 'error' }));
    if (action === 'in-phieu' || action === 'in-phu-phi') {
      const r = await api<any>(c, action === 'in-phieu' ? `/hoc-phi/receipt/${id}` : `/hoc-phi/extra-receipt/${id}`);
      if (r.status >= 400 || r.data.amount < 0) return back('Phiếu thu không hợp lệ hoặc không in được (chứng từ điều chỉnh).');
      const from = c.q.get('from') ?? '';
      const note = from === 'hoc-vien' ? (await api<any>(c, '/drafts/note-take', { body: {} })).data?.text : '';
      return printPage(c, r.data, [c.q.get('msg'), note].filter(Boolean).join(' — ') || undefined, from);
    }
    if (action === 'xoa-phieu') {
      if (c.me!.role !== 'admin') return redirect(url('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
      const r = await api<any>(c, `/hoc-phi/delete-preview/${id}`);
      if (r.status >= 400) return back(r.data?.message || 'Phiếu thu không hợp lệ.');
      const p = r.data;
      let h = layoutStart(c, SLUG, 'Xóa phiếu thu') + flash(c);
      h += `<div class="dtlx-qldt-card"><h2>Xóa phiếu thu nhập sai</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><tbody><tr><th>Số phiếu</th><td>${esc(p.code)}</td></tr><tr><th>Học viên</th><td>${esc(p.student)}</td></tr><tr><th>Ngày thu</th><td>${esc(dmy(p.date))}</td></tr><tr><th>Số tiền</th><td>${numberFormat(p.amount)} VNĐ</td></tr><tr><th>Hình thức</th><td>${esc(p.method)}</td></tr><tr><th>Đã thu hiện tại</th><td>${numberFormat(p.paid)} VNĐ</td></tr><tr><th>Công nợ sau khi xóa</th><td class="dtlx-qldt-text-danger">${numberFormat(p.debtAfter)} VNĐ</td></tr></tbody></table></div>`;
      if (p.reasons.length) h += `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${(p.reasons as string[]).map(esc).join('<br>')}</div><p>Dùng chức năng <strong>Điều chỉnh</strong> (chứng từ âm, có duyệt) cho các trường hợp này.</p><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">← Quay lại</a>`;
      else h += `<p>Phiếu bị xóa khỏi hệ thống; <strong>Đã thu</strong> và công nợ của học viên được tính lại như chưa lập phiếu. Bản sao phiếu được lưu vào lịch sử thay đổi và nhật ký.</p><form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'xoa-phieu', id }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><div class="dtlx-qldt-field"><label>Lý do xóa</label><input name="reason" placeholder="VD: nhập nhầm số tiền"></div><label><input type="checkbox" name="confirm" value="1" required> Tôi hiểu phiếu thu này sẽ bị xóa và công nợ được tính lại.</label><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-danger">Xóa phiếu thu</button><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Huỷ</a></div></form>`;
      return h + '</div>' + layoutEnd();
    }
    if (['xoa', 'bien-lai', 'dieu-chinh', 'sua'].includes(action)) {
      const r = await api<any>(c, `/hoc-phi/receipt/${id}`);
      if (r.status >= 400) return back('Phiếu thu không hợp lệ.');
      const p = r.data;
      if (action === 'dieu-chinh') {
        if (isHiddenPage('dieu-chinh-dao-tao')) return back('Chức năng điều chỉnh / hoàn tiền đang tạm ẩn.');
        if (c.me!.role !== 'admin') return redirect(url('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
        return redirect(url('dieu-chinh-dao-tao', { msg: `Điều chỉnh phiếu ${p.code} (${numberFormat(p.amount)} đ) của học viên ${p.student}: lập đề nghị "Ghi nhận hoàn tiền thực tế" hoặc "Điều chỉnh học phí / lịch đóng" bên dưới, ghi số phiếu vào Mã đối soát và Lý do.` }));
      }
      if (action === 'xoa') return back('Phiếu thu là chứng từ đã ghi nhận. Không được xóa trực tiếp; cần đối soát và lập điều chỉnh.');
      if (action === 'sua') return listPage(c);
      let h = layoutStart(c, SLUG, 'Học phí / Công nợ') + flash(c);
      h += `<div class="dtlx-qldt-card dtlx-qldt-receipt"><h2>${p.amount < 0 ? 'CHỨNG TỪ ĐIỀU CHỈNH HỌC PHÍ' : 'BIÊN LAI THU HỌC PHÍ'}</h2><p><strong>Số:</strong> ${esc(p.code)}</p><p><strong>Học viên:</strong> ${esc(p.student)}</p><p><strong>Ngày thu:</strong> ${esc(p.date)}</p><p><strong>Số tiền:</strong> ${esc(numberFormat(p.amount))} VNĐ</p>`;
      if (p.allocation.length) { h += '<h3>Phân bổ tại thời điểm thu</h3>'; for (const a of p.allocation) h += `<p>Đợt ${a.installment | 0} (${a.due_date ? 'hạn ' + esc(a.due_date) : 'chưa định ngày'}): ${esc(numberFormat(a.amount))} VNĐ · Còn thiếu sau lần thu: ${esc(numberFormat(a.remaining))} VNĐ</p>`; }
      h += `<p><strong>Ghi chú:</strong> ${esc(p.note)}</p><p><strong>Hình thức:</strong> ${esc(p.method)}</p><p><strong>Người thu:</strong> ${esc(p.collector)}</p><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-no-print" onclick="window.print()">In biên lai</button></div>`;
      return h + layoutEnd();
    }
    if (action === 'thu-tien') {
      const r = await api<any>(c, '/hoc-phi/form', { query: { hoc_vien_id: c.q.get('hoc_vien_id') ?? undefined } });
      if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
      const d = r.data;
      let h = layoutStart(c, SLUG, 'Học phí / Công nợ') + flash(c);
      h += `<div class="dtlx-qldt-card"><h2>Lập phiếu thu</h2><form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'thu-tien' }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}">`;
      h += `<div class="dtlx-qldt-field"><label>Học viên *</label><select name="hoc_vien_id" required><option value="">— Chọn học viên —</option>${(d.students as any[]).map((s) => `<option value="${s.id}"${s.id === d.selected ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>`;
      h += paymentFields(d.options, d.selected);
      h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày thu *</label><input type="date" required name="ngay_thu" value="${esc(d.today)}"></div><div class="dtlx-qldt-field"><label>Số tiền *</label><input type="number" min="1" step="1" required name="so_tien" value=""></div></div>`;
      h += `<div class="dtlx-qldt-field"><label>Hình thức</label><select name="hinh_thuc">${['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((m) => `<option>${m}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Ghi chú</label><input name="ghi_chu" value=""></div>`;
      h += `<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Thu tiền</button><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Huỷ</a></div></form></div>`;
      return h + layoutEnd();
    }
    return listPage(c);
  },

  async post(c, form) {
    const action = c.q.get('action') ?? '';
    if (action === 'nhac-no') {
      const r = await api<any>(c, `/hoc-phi/remind/${parseInt(c.q.get('id') ?? '0', 10) || 0}`, { body: {} });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Không gửi được nhắc nợ.', type: 'error' }));
    }
    if (action === 'xoa-phieu') {
      const id = parseInt(c.q.get('id') ?? '0', 10) || 0;
      const r = await api<any>(c, `/hoc-phi/delete-receipt/${id}`, { body: { confirm: String(form.get('confirm') ?? ''), reason: String(form.get('reason') ?? '') } });
      return redirect(url(SLUG, r.status >= 400 ? { action: 'xoa-phieu', id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' } : { msg: r.data.message }));
    }
    if (action !== 'thu-tien' && action !== 'sua') return redirect(url(SLUG));
    const body: Record<string, string> = { action };
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    const r = await api<any>(c, '/hoc-phi/collect', { body });
    if (r.status >= 400) return redirect(url(SLUG, { action, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    const msg = r.data?.message || 'Đã lập phiếu thu.';
    if (r.data?.id) return redirect(url(SLUG, { action: 'in-phieu', id: r.data.id, msg }));
    if (r.data?.entryId) return redirect(url(SLUG, { action: 'in-phu-phi', id: r.data.entryId, msg }));
    return redirect(url(SLUG, { msg }));
  },
};
