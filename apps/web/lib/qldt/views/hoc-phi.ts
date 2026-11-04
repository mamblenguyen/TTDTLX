/** Học phí / Công nợ – port của views/hoc-phi.php + payment_fields (payment-options.php). */
import { esc, numberFormat, url, dmy } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'hoc-phi';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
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

async function listPage(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/hoc-phi', { query: { s: c.q.get('s') ?? undefined, paged: c.q.get('paged') ?? undefined } });
  if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, admin = c.me!.role === 'admin';
  let h = layoutStart(c, SLUG, 'Học phí / Công nợ') + flash(c);
  h += `<div class="dtlx-qldt-toolbar"><span></span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'thu-tien' }))}">+ Thu tiền</a></div>`;
  h += `<div class="dtlx-qldt-card"><h2>Danh sách còn nợ</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Học viên</th><th>Tổng học phí</th><th>Đã thu</th><th>Còn nợ</th><th>Đợt quá hạn</th><th></th></tr></thead><tbody>`;
  for (const s of d.debts as any[]) h += `<tr><td>${esc(s.name)}</td><td>${numberFormat(s.total)}</td><td>${numberFormat(s.paid)}</td><td class="dtlx-qldt-text-danger">${numberFormat(s.debt)}</td><td>${s.overdue ? esc(numberFormat(s.overdue) + ' VNĐ') : '—'}</td><td><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'thu-tien', hoc_vien_id: s.id }))}">Thu tiền</a></td></tr>`;
  if (!d.debts.length) h += '<tr><td colspan="6" class="dtlx-qldt-table-empty">Không có công nợ.</td></tr>';
  h += '</tbody></table></div></div>';
  h += `<div class="dtlx-qldt-card"><h2>Lịch sử thu tiền</h2><form method="get" class="dtlx-qldt-inline-filter" style="margin-bottom:12px;"><input type="hidden" name="dtlx_qldt" value="hoc-phi"><input type="text" name="s" value="${esc(d.search)}" placeholder="Tìm theo số phiếu..."><button class="dtlx-qldt-btn">Tìm</button>${d.search ? `<a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Xoá lọc</a>` : ''}<span>${numberFormat(d.total)} phiếu thu</span></form>`;
  h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Phiếu</th><th>Ngày</th><th>Học viên</th><th>Số tiền</th><th>Hình thức</th><th>Người thu</th><th></th></tr></thead><tbody>';
  for (const p of d.receipts as any[]) h += `<tr><td>${esc(p.code)}</td><td>${esc(p.date ? dmy(p.date) : '—')}</td><td>${esc(p.student)}</td><td>${numberFormat(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.collector)}</td><td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'bien-lai', id: p.id }))}">Biên lai</a>${admin && p.amount > 0 ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'dieu-chinh', id: p.id }))}">Điều chỉnh</a>` : ''}</td></tr>`;
  h += '</tbody></table></div>';
  const pages = Math.ceil(d.total / d.limit);
  if (d.total > d.limit) { h += '<div class="dtlx-qldt-pagination">'; for (let i = 1; i <= pages; i++) h += `<a class="${i === d.page ? 'is-active' : ''}" href="${esc(url(SLUG, { s: d.search, paged: i }))}">${i}</a>`; h += '</div>'; }
  return h + '</div>' + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    const back = (msg: string) => redirect(url(SLUG, { msg, type: 'error' }));
    if (['xoa', 'bien-lai', 'dieu-chinh', 'sua'].includes(action)) {
      const r = await api<any>(c, `/hoc-phi/receipt/${id}`);
      if (r.status >= 400) return back('Phiếu thu không hợp lệ.');
      const p = r.data;
      if (action === 'dieu-chinh') {
        if (c.me!.role !== 'admin') return redirect(url('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
        return redirect(url('dieu-chinh-dao-tao', { msg: `Điều chỉnh phiếu ${p.code} (${numberFormat(p.amount)} đ) của học viên ${p.student}: lập đề nghị "Ghi nhận hoàn tiền thực tế" hoặc "Điều chỉnh học phí / lịch đóng" bên dưới, ghi số phiếu vào Mã đối soát và Lý do.` }));
      }
      if (action === 'xoa') return back('Phiếu thu là chứng từ đã ghi nhận. Không được xóa trực tiếp; cần đối soát và lập điều chỉnh.');
      if (action === 'sua') return listPage(c);
      let h = layoutStart(c, SLUG, 'Học phí / Công nợ') + flash(c);
      h += `<div class="dtlx-qldt-card dtlx-qldt-receipt"><h2>${p.amount < 0 ? 'CHỨNG TỪ ĐIỀU CHỈNH HỌC PHÍ' : 'BIÊN LAI THU HỌC PHÍ'}</h2><p><strong>Số:</strong> ${esc(p.code)}</p><p><strong>Học viên:</strong> ${esc(p.student)}</p><p><strong>Ngày thu:</strong> ${esc(p.date)}</p><p><strong>Số tiền:</strong> ${esc(numberFormat(p.amount))} VNĐ</p>`;
      if (p.allocation.length) { h += '<h3>Phân bổ tại thời điểm thu</h3>'; for (const a of p.allocation) h += `<p>Đợt ${a.installment | 0} (hạn ${esc(a.due_date)}): ${esc(numberFormat(a.amount))} VNĐ · Còn thiếu sau lần thu: ${esc(numberFormat(a.remaining))} VNĐ</p>`; }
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
    if (action !== 'thu-tien' && action !== 'sua') return redirect(url(SLUG));
    const body: Record<string, string> = { action };
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    const r = await api<any>(c, '/hoc-phi/collect', { body });
    if (r.status >= 400) return redirect(url(SLUG, { action, msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
    return redirect(url(SLUG, { msg: r.data?.message || 'Đã lập phiếu thu.' }));
  },
};
