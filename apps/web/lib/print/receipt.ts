/** Trang in Phiếu thu – Mẫu số C40-BB (Thông tư 107/2017/TT-BTC), khổ A5 ngang, trang độc lập (không dùng khung /admin). */
import { numberFormat } from '../format';
import { adminUrl } from '../urls';
import { esc } from './esc';

export interface ReceiptData {
  code: string; student: string; address: string; licenseClass: string; date: string | null; amount: number; note: string; method: string; collector: string;
  installments: number[]; kind: 'tuition' | 'extra'; feeType?: string;
}
export interface ReceiptOpts { unit: string; fallbackAddress?: string; words: string; back: { href: string; label: string }[]; flash?: string; extra?: { unitCode?: string; book?: string; debit?: string; credit?: string } }

/** Nội dung dòng "Nội dung": học phí hạng X (+ đợt N nếu phiếu thu đúng một đợt); phụ phí: loại phí + ghi chú. */
export function receiptContent(r: ReceiptData): string {
  if (r.kind === 'extra') return r.note || r.feeType || 'Khoản phí khác';
  const base = `Học phí${r.licenseClass ? ' hạng ' + r.licenseClass : ''}`;
  const withNote = r.installments.length === 1 ? `${base} - đợt ${r.installments[0]}` : base;
  return r.note ? `${withNote} — ${r.note}` : withNote;
}

const dots = (id: string, text: string, cls = '') => `<span class="v ${cls}" contenteditable="true" spellcheck="false" data-k="${id}">${esc(text)}</span>`;

export function receiptHtml(r: ReceiptData, o: ReceiptOpts): string {
  const [y, m, d] = (r.date ?? '').split('-');
  const content = receiptContent(r);
  const thuHo = /thu hộ/i.test(content) || /thu hộ/i.test(r.feeType ?? '');
  const x = o.extra ?? {};
  const money = numberFormat(r.amount);
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phiếu thu ${esc(r.code)}</title>
<style>
@page{size:A5 landscape;margin:0}
*{box-sizing:border-box}
html,body{margin:0;background:#e9ecf3;font-family:"Times New Roman",Times,serif;color:#000}
.tools{max-width:210mm;margin:10px auto;padding:8px 12px;font:14px/1.4 Arial,sans-serif;display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:#fff;border-radius:6px}
.tools button,.tools a.b{background:#1c2b63;color:#fff;border:0;border-radius:4px;padding:7px 14px;cursor:pointer;text-decoration:none;font:14px Arial,sans-serif}
.tools .ok{color:#136f2b;font-weight:bold;width:100%}.tools .hint{color:#555;font-size:12px;width:100%}
.sheet{position:relative;width:210mm;height:148mm;margin:0 auto 20px;background:#fff;padding:7mm 10mm 6mm;font-size:12.5pt;line-height:1.35;overflow:hidden}
.blue{color:#1c2b63}.it{font-style:italic}.b{font-weight:bold}
.top{display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:6px}
.top .l{font-style:italic;font-size:11pt}.top .c{text-align:center}.top .r{font-size:10.5pt}
.title{font-size:23pt;font-weight:bold;letter-spacing:3px;line-height:1.1;color:#1c2b63}
.r .form{font-weight:bold;color:#1c2b63;text-align:right}.r small{display:block;font-style:italic;font-size:8pt;text-align:right;color:#1c2b63;line-height:1.15}
.r .nc{padding-left:30%}
.row{display:flex;align-items:baseline;gap:5px;margin-top:2px}
.row .lb{white-space:nowrap;color:#1c2b63}
.v{flex:1;border-bottom:1px dotted #000;min-height:1.3em;padding:0 2px;color:#000;outline:none}
.v:focus{background:#fffbe0}.v.sh{flex:0 0 38mm}.v.dd{flex:0 0 auto;min-width:8mm;text-align:center}
.top .l .v,.top .c .v,.r .v{display:inline-block;min-width:20mm}
.sign{display:grid;grid-template-columns:1fr 1fr 1fr;text-align:center;margin-top:4px;position:relative}
.sign .t{font-weight:bold;color:#1c2b63;text-transform:uppercase;font-size:11.5pt}.sign .s{font-style:italic;font-size:10.5pt;color:#1c2b63}
.sign .space{height:13mm;display:flex;align-items:center;justify-content:center}
.sign .name{font-weight:bold}
.stamp{display:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-8deg);border:2px solid #d4141c;color:#d4141c;font:bold 17pt Arial,sans-serif;padding:2px 14px;letter-spacing:2px;opacity:.85;pointer-events:none}
.stamp.on{display:block}
.rec{margin-top:3px}
.sign2{display:grid;grid-template-columns:1fr 1fr;margin-top:3px;text-align:center}
.sign2 .rt{text-align:right;padding-right:8mm;font-style:italic;color:#1c2b63}
.foot{margin-top:6px;font-size:10.5pt;color:#1c2b63}
@media print{html,body{background:#fff}.tools{display:none}.sheet{margin:0;box-shadow:none}.v:focus{background:none}}
</style></head><body>
<div class="tools"><button type="button" onclick="window.print()">In phiếu thu</button>
<label><input type="checkbox" id="thuho"${thuHo ? ' checked' : ''}> Thêm dấu THU HỘ</label>
${o.back.map((b) => `<a class="b" href="${esc(b.href)}">${esc(b.label)}</a>`).join('')}
${o.flash ? `<div class="ok">${esc(o.flash)}</div>` : ''}
<div class="hint">Bấm vào chữ đen để sửa (Enter = xong); khi in tắt đầu trang/chân trang, tỷ lệ 100%, khổ A5 ngang.</div></div>
<div class="sheet" id="sheet">
<div class="top">
 <div class="l"><div>Đơn vị: ${dots('unit', o.unit)}</div><div>Mã QHNS: ${dots('qhns', x.unitCode ?? '')}</div></div>
 <div class="c"><div class="title">PHIẾU THU</div><div class="it">Ngày ${dots('d', d ?? '', 'dd')} tháng ${dots('m', m ?? '', 'dd')} năm ${dots('y', y ?? '', 'dd')}</div><div>Số: ${dots('no', r.code)}</div></div>
 <div class="r"><div class="form">Mẫu số: C40-BB</div><small>(Ban hành kèm theo Thông tư số 107/2017/TT-BTC ngày 10/10/2017 của Bộ Tài chính)</small><div class="nc">Quyển số: ${dots('book', x.book ?? '')}</div><div class="nc">Nợ: ${dots('debit', x.debit ?? '')}</div><div class="nc">Có: ${dots('credit', x.credit ?? '')}</div></div>
</div>
<div class="row"><span class="lb">Họ và tên người nộp tiền:</span>${dots('payer', r.student)}</div>
<div class="row"><span class="lb">Địa chỉ:</span>${dots('addr', r.address || o.fallbackAddress || '')}</div>
<div class="row"><span class="lb">Nội dung:</span>${dots('content', content)}</div>
<div class="row"><span class="lb">Số tiền:</span>${dots('amt', money, 'sh')}<span class="lb">(Loại tiền):</span>${dots('cur', 'VNĐ')}</div>
<div class="row"><span class="lb">(Viết bằng chữ):</span>${dots('words', o.words)}</div>
<div class="row"><span class="lb">Kèm theo:</span>${dots('att', '')}</div>
<div class="sign">
 <div><div class="t">Thủ trưởng đơn vị</div><div class="s">(Ký, họ tên, đóng dấu)</div><div class="space"></div></div>
 <div><div class="t">Kế toán trưởng</div><div class="s">(Ký, họ tên)</div><div class="space"></div></div>
 <div><div class="t">Người lập</div><div class="s">(Ký, họ tên)</div><div class="space"><span class="name v ![flex:0_1_auto] ![border:0]" contenteditable="true" spellcheck="false">${esc(r.collector)}</span></div></div>
 <div class="stamp${thuHo ? ' on' : ''}" id="stamp">THU HỘ</div>
</div>
<div class="rec">Đã nhận đủ số tiền:&nbsp; - bằng số: ${dots('recnum', money + ' VNĐ')}</div>
<div class="row ![margin-top:0]"><span class="lb">&nbsp;&nbsp;- Bằng chữ:</span>${dots('recwords', o.words)}</div>
<div class="sign2"><div><div class="b blue">NGƯỜI NỘP</div><div class="it blue">(Ký, họ tên)</div></div><div><div class="rt">Ngày…….tháng …….năm …….</div><div class="b blue">THỦ QUỸ</div><div class="it blue">(Ký, họ tên)</div></div></div>
<div class="foot">+ Tỷ giá ngoại tệ (vàng bạc, đá quý): ${dots('fx', '')}<br>+ Số tiền quy đổi: ${dots('conv', '')}</div>
</div>
<script>
document.getElementById('thuho').addEventListener('change',function(){document.getElementById('stamp').classList.toggle('on',this.checked)});
document.querySelectorAll('[contenteditable]').forEach(function(e){e.addEventListener('keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();e.blur()}})});
</script></body></html>`;
}

export const receiptBackLinks = (kind: 'hoc-phi' | 'hoc-vien') => kind === 'hoc-vien'
  ? [{ href: adminUrl('hoc-vien'), label: '← Danh sách học viên' }, { href: adminUrl('hoc-vien', { action: 'them' }), label: '+ Thêm học viên mới' }]
  : [{ href: adminUrl('hoc-phi'), label: '← Học phí / Công nợ' }];
