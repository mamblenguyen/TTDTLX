'use client';

import { useEffect, useRef, useState } from 'react';
import { decodeQrFromImage } from './qr';

interface Fields { so?: string; ho_ten?: string; ngay_sinh?: string; gioi_tinh?: string; dia_chi?: string; que_quan?: string; ngay_cap?: string; noi_cap?: string; het_han?: string; hang?: string }
type SlotKey = 'cccd_front' | 'cccd_back';
const SLOTS: { key: SlotKey; label: string; hint: string }[] = [
  { key: 'cccd_front', label: 'Mặt trước CCCD', hint: 'Có mã QR: tự điền họ tên, số, ngày sinh, địa chỉ' },
  { key: 'cccd_back', label: 'Mặt sau CCCD', hint: 'Ngày cấp, nơi cấp' },
];

/** Thu nhỏ ảnh chụp (tối đa 1800px, JPEG) cho nhẹ khi quét và lưu; lỗi thì dùng ảnh gốc. */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
/** Bản xoay 90° hoặc 270° của ảnh (ảnh chụp thẻ nằm ngang/ngược): đọc chữ thử theo từng hướng. */
async function rotated(file: File, deg: 90 | 270): Promise<File> {
  try {
    const bmp = await createImageBitmap(file), c = document.createElement('canvas'); c.width = bmp.height; c.height = bmp.width;
    const ctx = c.getContext('2d')!; ctx.translate(c.width / 2, c.height / 2); ctx.rotate((deg * Math.PI) / 180); ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return blob ? new File([blob], `r${deg}.jpg`, { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
/**
 * Bản đen trắng chỉ giữ phần TỐI (chữ in đen trên thẻ), bỏ nền họa tiết nhiều màu: giúp đọc chữ chính xác hơn hẳn ảnh màu.
 * Ngưỡng tính theo độ sáng trung vị của ảnh (`ratio` × trung vị); ảnh nhỏ được phóng lên ~1600px.
 */
async function darkText(file: File, ratio: number): Promise<File> {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(2, Math.max(1, 1600 / Math.max(bmp.width, bmp.height)));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const ctx = c.getContext('2d')!; ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Array(256).fill(0);
    for (let i = 0; i < d.length; i += 4) { const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]); d[i] = g; hist[g]++; }
    const half = (c.width * c.height) / 2; let med = 128, s = 0;
    for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= half) { med = v; break; } }
    const t = med * ratio;
    for (let i = 0; i < d.length; i += 4) { const v = d[i] < t ? 0 : 255; d[i] = d[i + 1] = d[i + 2] = v; }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    return blob ? new File([blob], `dark${Math.round(ratio * 100)}.png`, { type: 'image/png' }) : file;
  } catch { return file; }
}
/** Đặt giá trị cho ô của form (kể cả ô do React quản lý) và đánh dấu ô vừa tự điền. */
function setField(form: HTMLFormElement, name: string, v: string): boolean {
  const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
  if (!el || !('value' in el) || !v) return false;
  if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === v)) return false;
  Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  el.classList.add('ring-2', 'ring-amber-400');
  return true;
}
/** Số thứ tự dòng giấy tờ (docs[i]) theo loại, để điền vào đúng bảng giấy tờ. */
function docIndex(form: HTMLFormElement, type: string): number {
  for (const el of Array.from(form.querySelectorAll<HTMLInputElement>('input[type=hidden][name^="docs["][name$="][type]"]'))) if (el.value === type) return Number(/docs\[(\d+)\]/.exec(el.name)![1]);
  return -1;
}
function attach(form: HTMLFormElement, name: string, file: File): boolean {
  const el = form.elements.namedItem(name) as HTMLInputElement | null;
  if (!el || el.type !== 'file') return false;
  const dt = new DataTransfer(); dt.items.add(file); el.files = dt.files; el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/**
 * Tải ảnh CCCD: ưu tiên đọc mã QR trên thẻ (chính xác nhất), nếu không có QR thì đọc chữ ngay trên máy chủ (ảnh không gửi ra ngoài).
 * Tự điền các ô liên quan và gắn ảnh vào bảng giấy tờ để lưu cùng hồ sơ.
 * `required` = CCCD bắt buộc (thêm mới học viên trong nước): thiếu số CCCD hoặc ảnh hai mặt thì không gửi được biểu mẫu.
 */
export function DocScanner({ getForm, required }: { getForm: () => HTMLFormElement | null; required: boolean }) {
  const [files, setFiles] = useState<Partial<Record<SlotKey, File>>>({}), [thumbs, setThumbs] = useState<Partial<Record<SlotKey, string>>>({});
  const [busy, setBusy] = useState<SlotKey | ''>(''), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [filled, setFilled] = useState<string[]>([]);
  const filesRef = useRef(files); filesRef.current = files;
  const qrRef = useRef('');
  // CCCD bắt buộc: hai ô tải ảnh CCCD trong bảng giấy tờ phải có ảnh (ảnh chọn ở trên được gắn vào đó)
  useEffect(() => {
    const form = getForm(), i = form ? docIndex(form, 'CCCD') : -1;
    if (!form || i < 0) return;
    const els = [`doc_file_${i}`, `doc_file_${i}_b`].map((n) => form.elements.namedItem(n) as HTMLInputElement | null).filter(Boolean) as HTMLInputElement[];
    for (const el of els) el.required = required;
    return () => { for (const el of els) el.required = false; };
  }, [required, getForm]);
  useEffect(() => () => { Object.values(thumbs).forEach((u) => u && URL.revokeObjectURL(u)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Gửi lên máy chủ (ảnh + nội dung QR nếu có) rồi điền form theo kết quả. */
  async function run(use: Partial<Record<SlotKey, File>>, only: 'front' | 'back') {
    const form = getForm(); if (!form) return;
    try {
      const hasQr = !!qrRef.current;
      const post = async (list: (File | undefined)[], alt: boolean) => {
        const fd = new FormData(); fd.set('kind', 'cccd'); if (hasQr) fd.set('qr', qrRef.current); if (alt) fd.set('alt', '1');
        for (const x of list) if (x) fd.append('files', x);
        const res = await fetch('/api/doc-scan', { method: 'POST', body: fd, credentials: 'same-origin' });
        return { res, data: await res.json().catch(() => ({})) };
      };
      let r: { res: Response; data: any };
      if (hasQr) r = await post([use.cccd_front, use.cccd_back], false);
      else if (only === 'back') r = await post([use.cccd_back], false);
      else if (use.cccd_front) {   // không có QR: đọc chữ từ ảnh chỉ giữ nét chữ đen (3 ngưỡng, bỏ phiếu); không thấy số CCCD thì thử thêm hai hướng xoay
        const ds = [await darkText(use.cccd_front, 0.63), await darkText(use.cccd_front, 0.7), await darkText(use.cccd_front, 0.78)];
        r = await post(ds, true);
        if (r.res.ok && !r.data?.fields?.so) { const r2 = await post([await rotated(ds[0], 90), await rotated(ds[0], 270), await rotated(ds[2], 90)], true); if (r2.res.ok && r2.data?.fields?.so) r = r2; }
      } else return;
      const { res, data } = r;
      if (!res.ok) { setMsg({ ok: false, text: data?.message || 'Không quét được ảnh này.' }); return; }
      const fl: Fields = data.fields ?? {}, done: string[] = [], put = (n: string, v: string | undefined, label: string) => { if (v && setField(form, n, v) && label) done.push(label); };
      put('ho_ten', fl.ho_ten, 'Họ tên'); put('ngay_sinh', fl.ngay_sinh, 'Ngày sinh'); put('cccd', fl.so, 'Số CCCD'); put('dia_chi', fl.dia_chi, 'Địa chỉ');
      put('gioi_tinh', fl.gioi_tinh, 'Giới tính'); put('cccd_ngay_cap', fl.ngay_cap, 'Ngày cấp CCCD'); put('cccd_noi_cap', fl.noi_cap, 'Nơi cấp CCCD');
      const i = docIndex(form, 'CCCD');
      if (i >= 0) {
        put(`docs[${i}][document_no]`, fl.so, ''); put(`docs[${i}][issue_date]`, fl.ngay_cap, ''); put(`docs[${i}][issuer]`, fl.noi_cap, '');
        if (use.cccd_front) attach(form, `doc_file_${i}`, use.cccd_front); if (use.cccd_back) attach(form, `doc_file_${i}_b`, use.cccd_back);
      }
      setFilled(done);
      setMsg({ ok: data.source === 'qr', text: data.message });
    } catch { setMsg({ ok: false, text: 'Không kết nối được máy chủ để quét. Thử lại hoặc nhập tay.' }); }
  }

  async function pick(slot: SlotKey, raw: File | undefined) {
    if (!raw) return;
    setBusy(slot); setMsg(null);
    try {
      const f = await shrink(raw), next = { ...filesRef.current, [slot]: f }; setFiles(next);
      setThumbs((t) => { if (t[slot]) URL.revokeObjectURL(t[slot]!); return { ...t, [slot]: URL.createObjectURL(f) }; });
      const q = await decodeQrFromImage(raw).catch(() => null); if (q) qrRef.current = q;   // QR chính xác nhất: thử trước trên ảnh gốc
      await run(next, slot === 'cccd_back' ? 'back' : 'front');
    } finally { setBusy(''); }
  }

  return (
    <section aria-label="Tải ảnh CCCD" className="mb-5 rounded-2xl border border-brand/25 bg-gradient-to-br from-brand/5 to-white p-4 sm:p-5" data-doc-scan>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[15px] font-bold text-slate-800">Ảnh CCCD — tự điền thông tin</h3>
        {required ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">Bắt buộc</span> : null}
      </div>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Tải ảnh hai mặt CCCD: hệ thống đọc mã QR trên thẻ để điền sẵn các ô bên dưới và lưu ảnh vào hồ sơ. Luôn kiểm tra lại các ô vừa điền (viền vàng) trước khi lưu.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {SLOTS.map((s) => {
          const has = !!files[s.key], loading = busy === s.key;
          return (
            <label key={s.key} className={`group relative flex min-h-[132px] cursor-pointer items-center gap-4 overflow-hidden rounded-xl border-2 p-3 transition ${has ? 'border-emerald-400 bg-emerald-50/60' : 'border-dashed border-slate-300 bg-white hover:border-brand hover:bg-brand/5'}`}>
              {thumbs[s.key] ? <img src={thumbs[s.key]} alt={s.label} className="h-[104px] w-[150px] shrink-0 rounded-lg border border-slate-200 bg-slate-100 object-contain" />
                : <span className="grid h-[104px] w-[150px] shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400 group-hover:bg-white" aria-hidden="true"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M14 10h4M14 14h4M6 16c.6-1.6 1.6-2.4 3-2.4s2.4.8 3 2.4" /></svg></span>}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-800">{s.label}{required ? <span className="text-red-600"> *</span> : null}</span>
                <small className="mt-0.5 block text-xs leading-snug text-slate-500">{s.hint}</small>
                <span className={`mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold ${has ? 'bg-white text-emerald-700 ring-1 ring-emerald-300' : 'bg-brand text-white shadow-sm group-hover:brightness-110'}`}>
                  {loading ? 'Đang đọc ảnh…' : has ? '✓ Đã nhận · Chọn ảnh khác' : '＋ Chọn ảnh'}
                </span>
              </span>
              <input type="file" accept="image/jpeg,image/png,image/webp" data-scan-slot={s.key} onChange={(e) => { void pick(s.key, e.target.files?.[0]); e.target.value = ''; }} className="sr-only" />
            </label>
          );
        })}
      </div>
      {msg ? <p role="status" className={`mb-0 mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{msg.text}{filled.length ? ` Đã điền: ${filled.join(', ')}.` : ''}</p> : null}
      <details className="mt-3 text-[13px] text-slate-700"><summary className="cursor-pointer font-semibold text-brand">Mẹo chụp để đọc được mã QR</summary><ul className="mb-0 mt-1 list-disc pl-5"><li>Đặt thẻ phẳng, chụp thẳng từ trên xuống, không nghiêng, không lóa đèn.</li><li>Ra chỗ sáng, giữ yên máy, <strong>chạm vào mã QR trên thẻ để lấy nét</strong>: thấy rõ từng ô vuông nhỏ của mã QR là được.</li><li>Chụp gần để mã QR chiếm khoảng 1/6 ảnh trở lên; thẻ nằm ngang hay dọc đều được.</li><li>Ảnh mờ, rung hoặc mã QR nhòe thì không đọc được: hãy chụp lại, hoặc nhập tay các ô bên dưới (ảnh vẫn được lưu vào hồ sơ).</li></ul></details>
    </section>
  );
}
