'use client';

import { useEffect, useRef, useState } from 'react';
import { decodeQrFromImage, decodeQrFromVideo } from './qr';

interface Fields { so?: string; ho_ten?: string; ngay_sinh?: string; gioi_tinh?: string; dia_chi?: string; que_quan?: string; ngay_cap?: string; noi_cap?: string; het_han?: string; hang?: string }
interface Slot { key: 'cccd_front' | 'cccd_back' | 'gplx'; label: string; hint: string }
const SLOTS: Slot[] = [
  { key: 'cccd_front', label: 'CCCD mặt trước', hint: 'Họ tên, số, ngày sinh, địa chỉ' },
  { key: 'cccd_back', label: 'CCCD mặt sau', hint: 'Ngày cấp, nơi cấp' },
  { key: 'gplx', label: 'GPLX (nếu có)', hint: 'Số, hạng, ngày cấp, nơi cấp' },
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
 * Quét CCCD / GPLX: chụp hoặc chọn ảnh → máy chủ đọc chữ (không gửi ra ngoài) → tự điền các ô liên quan và gắn ảnh vào bảng giấy tờ để lưu cùng hồ sơ.
 * `required` = CCCD bắt buộc (thêm mới học viên trong nước): thiếu số CCCD hoặc ảnh hai mặt thì không gửi được biểu mẫu.
 */
export function DocScanner({ getForm, required }: { getForm: () => HTMLFormElement | null; required: boolean }) {
  const [files, setFiles] = useState<Partial<Record<Slot['key'], File>>>({}), [busy, setBusy] = useState<string>(''), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [filled, setFilled] = useState<string[]>([]);
  const filesRef = useRef(files); filesRef.current = files;
  const qrRef = useRef(''), [cam, setCam] = useState(false);
  // CCCD bắt buộc: hai ô tải ảnh CCCD trong bảng giấy tờ phải có ảnh (ảnh quét ở trên được gắn vào đó)
  useEffect(() => {
    const form = getForm(), i = form ? docIndex(form, 'CCCD') : -1;
    if (!form || i < 0) return;
    const els = [`doc_file_${i}`, `doc_file_${i}_b`].map((n) => form.elements.namedItem(n) as HTMLInputElement | null).filter(Boolean) as HTMLInputElement[];
    for (const el of els) el.required = required;
    return () => { for (const el of els) el.required = false; };
  }, [required, getForm]);

  /** Gửi lên máy chủ (ảnh + nội dung QR nếu có) rồi điền form theo kết quả. */
  async function run(kind: 'cccd' | 'gplx', use: Partial<Record<Slot['key'], File>>, only?: 'front' | 'back') {
    const form = getForm(); if (!form) return;
    try {
      const fd = new FormData(); fd.set('kind', kind); const hasQr = kind === 'cccd' && !!qrRef.current; if (hasQr) fd.set('qr', qrRef.current);
      let list: (File | undefined)[];
      if (kind === 'gplx') list = [use.gplx];
      else if (hasQr) list = [use.cccd_front, use.cccd_back];
      else if (only === 'back') list = [use.cccd_back];
      else if (use.cccd_front) { list = [use.cccd_front, await rotated(use.cccd_front, 90), await rotated(use.cccd_front, 270)]; fd.set('alt', '1'); }   // không có QR: thử đọc chữ theo cả 3 hướng
      else list = [];
      for (const x of list) if (x) fd.append('files', x);
      if (!hasQr && !list.some(Boolean)) return;
      const res = await fetch('/api/doc-scan', { method: 'POST', body: fd, credentials: 'same-origin' }), data = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: data?.message || 'Không quét được ảnh này.' }); return; }
      const fl: Fields = data.fields ?? {}, done: string[] = [], put = (n: string, v: string | undefined, label: string) => { if (v && setField(form, n, v) && label) done.push(label); };
      if (kind === 'cccd') {
        put('ho_ten', fl.ho_ten, 'Họ tên'); put('ngay_sinh', fl.ngay_sinh, 'Ngày sinh'); put('cccd', fl.so, 'Số CCCD'); put('dia_chi', fl.dia_chi, 'Địa chỉ');
        put('gioi_tinh', fl.gioi_tinh, 'Giới tính'); put('cccd_ngay_cap', fl.ngay_cap, 'Ngày cấp CCCD'); put('cccd_noi_cap', fl.noi_cap, 'Nơi cấp CCCD');
        const i = docIndex(form, 'CCCD');
        if (i >= 0) {
          put(`docs[${i}][document_no]`, fl.so, ''); put(`docs[${i}][issue_date]`, fl.ngay_cap, ''); put(`docs[${i}][issuer]`, fl.noi_cap, '');
          if (use.cccd_front) attach(form, `doc_file_${i}`, use.cccd_front); if (use.cccd_back) attach(form, `doc_file_${i}_b`, use.cccd_back);
        }
      } else {
        put('gplx_cu_hang', fl.hang, 'Hạng GPLX'); put('gplx_cu_so', fl.so, 'Số GPLX'); put('gplx_cu_ngay_cap', fl.ngay_cap, 'Ngày cấp GPLX'); put('gplx_cu_noi_cap', fl.noi_cap, 'Nơi cấp GPLX');
        const i = docIndex(form, 'GPLX');
        if (i >= 0) { put(`docs[${i}][document_no]`, fl.so, ''); put(`docs[${i}][issue_date]`, fl.ngay_cap, ''); put(`docs[${i}][expiry_date]`, fl.het_han, ''); put(`docs[${i}][issuer]`, fl.noi_cap, ''); if (use.gplx) attach(form, `doc_file_${i}`, use.gplx); }
        else if (data.found) done.push('(hạng đăng ký này không có mục GPLX đang có nên chưa lưu thông tin GPLX)');
      }
      setFilled(done);
      setMsg({ ok: data.source === 'qr' || (kind === 'gplx' && !!data.found), text: data.message });
    } catch { setMsg({ ok: false, text: 'Không kết nối được máy chủ để quét. Thử lại hoặc nhập tay.' }); }
  }

  async function pick(slot: Slot['key'], raw: File | undefined) {
    if (!raw) return;
    setBusy(slot); setMsg(null);
    try {
      const f = await shrink(raw), next = { ...filesRef.current, [slot]: f }; setFiles(next);
      if (slot !== 'gplx') { const q = await decodeQrFromImage(raw).catch(() => null); if (q) qrRef.current = q; }   // QR chính xác nhất: thử trước trên ảnh gốc
      await run(slot === 'gplx' ? 'gplx' : 'cccd', next, slot === 'cccd_back' ? 'back' : 'front');
    } finally { setBusy(''); }
  }
  /** Camera đã đọc được mã QR: điền ngay (kèm ảnh đã chọn nếu có). */
  async function onQr(text: string) {
    setCam(false); qrRef.current = text; setBusy('qr'); setMsg(null);
    try { await run('cccd', filesRef.current, 'front'); } finally { setBusy(''); }
  }

  return (
    <section aria-label="Quét giấy tờ" className="mb-5 rounded-xl border border-brand/30 bg-brand/5 p-4" data-doc-scan>
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Quét giấy tờ để tự điền{required ? ' (CCCD bắt buộc)' : ''}</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Chụp hoặc chọn ảnh giấy tờ: ưu tiên đọc mã QR trên CCCD (chính xác nhất); nếu không có QR thì đọc chữ ngay trên máy chủ (ảnh không gửi ra ngoài). Tự điền các ô bên dưới và lưu ảnh vào hồ sơ giấy tờ của học viên.  <strong>Luôn kiểm tra lại các ô vừa điền</strong> (viền vàng) trước khi lưu.</p>
      <details className="mb-3 text-[13px] text-slate-700"><summary className="cursor-pointer font-semibold text-brand">Mẹo chụp để quét được (đặc biệt là mã QR)</summary><ul className="mb-0 mt-1 list-disc pl-5"><li>Đặt thẻ nằm phẳng, chụp thẳng từ trên xuống, không nghiêng, không lóa đèn.</li><li>Ra chỗ sáng, giữ yên máy, <strong>chạm vào mã QR trên thẻ để lấy nét</strong>: nhìn thấy rõ từng ô vuông nhỏ của mã QR là được.</li><li>Chụp gần để mã QR chiếm khoảng 1/6 ảnh trở lên; thẻ nằm ngang hay dọc đều được.</li><li>Ảnh mờ, rung hoặc mã QR nhòe thì không đọc được: hãy chụp lại, hoặc bấm quét mã QR bằng camera, hoặc nhập tay các ô bên dưới (ảnh vẫn được lưu vào hồ sơ).</li></ul></details>
      <div className="mb-3"><button type="button" onClick={() => setCam(true)} data-scan-qr className="min-h-[42px] cursor-pointer rounded-lg border border-brand bg-white px-4 text-sm font-semibold text-brand">Hoặc quét mã QR bằng camera</button>{busy === 'qr' ? <small className="ml-2 font-semibold text-brand">Đang điền…</small> : null}</div>
      <div className="grid gap-3 sm:grid-cols-3">
        {SLOTS.map((s) => (
          <label key={s.key} className="block rounded-lg border border-dashed border-slate-300 bg-white p-3 text-sm">
            <span className="font-semibold text-slate-800">{s.label}{required && s.key !== 'gplx' ? <span className="text-red-600"> *</span> : null}</span>
            <small className="block text-xs text-slate-500">{s.hint}</small>
            <input type="file" accept="image/jpeg,image/png,image/webp" data-scan-slot={s.key} onChange={(e) => { void pick(s.key, e.target.files?.[0]); e.target.value = ''; }} className="mt-2 block w-full text-[13px]" />
            {busy === s.key ? <small className="mt-1 block font-semibold text-brand">Đang đọc ảnh…</small> : files[s.key] ? <small className="mt-1 block font-semibold text-emerald-700">✓ Đã nhận ảnh</small> : null}
          </label>
        ))}
      </div>
      {msg ? <p role="status" className={`mb-0 mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{msg.text}{filled.length ? ` Đã điền: ${filled.join(', ')}.` : ''}</p> : null}
      {cam ? <QrCamera onResult={(t) => void onQr(t)} onClose={() => setCam(false)} /> : null}
    </section>
  );
}

/** Cửa sổ camera: đưa mã QR ở mặt trước CCCD (góc trên bên trái) vào khung, tự nhận khi đọc được. */
function QrCamera({ onResult, onClose }: { onResult: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), canvas = useRef<HTMLCanvasElement>(null), [err, setErr] = useState(''), cb = useRef(onResult);
  cb.current = onResult;
  useEffect(() => {
    let stop = false, stream: MediaStream | null = null, timer = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!; v.srcObject = stream; await v.play();
        const tick = async () => {
          if (stop) return;
          const t = await decodeQrFromVideo(v, canvas.current!).catch(() => null);
          if (t) { cb.current(t); return; }
          timer = window.setTimeout(tick, 200);
        };
        tick();
      } catch { setErr('Không mở được camera. Hãy cho phép dùng camera cho trang web này (cần kết nối https), hoặc chọn ảnh CCCD có mã QR rõ nét ở các ô bên dưới.'); }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label="Quét mã QR CCCD" className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-[460px] rounded-2xl bg-white p-4 shadow-xl">
        <h3 className="m-0 text-base font-bold text-slate-800">Quét mã QR trên CCCD</h3>
        <p className="mb-2 mt-1 text-[13px] text-slate-600">Đưa mã QR (mặt trước, góc trên bên trái) vào giữa khung, giữ yên, đủ sáng. Tự nhận khi đọc được.</p>
        {err ? <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{err}</p> : <video ref={video} playsInline muted className="aspect-[4/3] w-full rounded-lg bg-black object-cover" />}
        <canvas ref={canvas} hidden />
        <div className="mt-3 flex justify-end"><button type="button" onClick={onClose} className="min-h-[42px] cursor-pointer rounded-lg border border-slate-300 px-4 text-sm font-semibold">Đóng</button></div>
      </div>
    </div>
  );
}

