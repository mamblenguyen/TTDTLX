/**
 * Đọc mã QR bằng ZXing (WebAssembly chạy ngay trên trình duyệt, tệp wasm đặt sẵn trong /assets, không tải từ ngoài).
 * Mã QR trên CCCD nhỏ và dày (chỉ vài điểm ảnh mỗi ô) nên phải thử nhiều mức phóng to; jsQR không đọc nổi loại này.
 */
type Reader = typeof import('zxing-wasm/reader');
let reader: Promise<Reader> | null = null;
function load(): Promise<Reader> {
  reader ??= import('zxing-wasm/reader').then((m) => {
    m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? '/assets/zxing_reader.wasm' : prefix + path) }, fireImmediately: true });
    return m;
  }).catch((e) => { reader = null; throw e; });
  return reader;
}
async function readData(img: ImageData, fast = false): Promise<string | null> {
  const { readBarcodes } = await load();
  const r = await readBarcodes(img, { formats: ['QRCode'], tryHarder: true, tryRotate: !fast, tryInvert: !fast, tryDownscale: !fast, maxNumberOfSymbols: 1 });
  const hit = r.find((x) => x.isValid && x.text);
  return hit ? hit.text : null;
}
const MAX_SIDE = 4200;

/** Làm nét (unsharp mask) trên thang xám: ảnh QR hơi nhòe sẽ rõ lại ranh giới ô đen/trắng. */
function sharpen(img: ImageData, radius: number): ImageData {
  const { width: w, height: h, data: d } = img, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  const r = Math.max(1, Math.round(radius)), tmp = new Float32Array(w * h), blur = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {          // làm mờ hộp theo hàng
    let acc = 0, cnt = 0; const row = y * w;
    for (let x = -r; x < w; x++) {
      const add = x + r, del = x - r - 1;
      if (add < w) { acc += g[row + add]; cnt++; }
      if (del >= 0) { acc -= g[row + del]; cnt--; }
      if (x >= 0) tmp[row + x] = acc / cnt;
    }
  }
  for (let x = 0; x < w; x++) {          // rồi theo cột
    let acc = 0, cnt = 0;
    for (let y = -r; y < h; y++) {
      const add = y + r, del = y - r - 1;
      if (add < h) { acc += tmp[add * w + x]; cnt++; }
      if (del >= 0) { acc -= tmp[del * w + x]; cnt--; }
      if (y >= 0) blur[y * w + x] = acc / cnt;
    }
  }
  for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, 1.8 * g[i] - 0.8 * blur[i])); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  return img;
}

/**
 * Đọc QR từ một ảnh: cả ảnh ở nhiều mức phóng to, rồi quét lưới cửa sổ nhỏ (mã QR chỉ chiếm ~10% ảnh chụp cả thẻ + nền,
 * cần cắt sát rồi phóng to mới đọc được). Có giới hạn thời gian; `onProgress` báo tiến độ 0–1.
 */
export async function decodeQrFromImage(file: Blob, onProgress?: (p: number) => void): Promise<string | null> {
  const bmp = await createImageBitmap(file);
  if ('BarcodeDetector' in window) {
    try { const d = new (window as any).BarcodeDetector({ formats: ['qr_code'] }); const r = await d.detect(bmp); if (r?.[0]?.rawValue) return r[0].rawValue as string; } catch { /* dùng ZXing */ }
  }
  const W = bmp.width, H = bmp.height, c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!, t0 = Date.now();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const attempt = async (sx: number, sy: number, sw: number, sh: number, target: number, fast: boolean, sharp = false): Promise<string | null> => {
    sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy)); sw = Math.min(W - sx, Math.round(sw)); sh = Math.min(H - sy, Math.round(sh));
    if (sw < 60 || sh < 60) return null;
    const k = Math.min(4, MAX_SIDE / Math.max(sw, sh), Math.max(1, target / Math.max(sw, sh)));
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    return readData(sharp ? sharpen(img, Math.max(c.width, c.height) / 90) : img, fast);
  };
  // 1) cả ảnh: gốc rồi phóng to (ảnh nhỏ cần phóng mới thấy rõ từng ô QR)
  for (const mul of [1, 3]) { const hit = await attempt(0, 0, W, H, Math.max(W, H) * mul, false); if (hit) return hit; }
  // 2) định vị mã QR: vùng có nhiều cạnh đen/trắng dày đặc và gọn (mã QR), rồi cắt sát + phóng to ở vài mức
  onProgress?.(0.3);
  const cands = findQrCandidates(bmp);
  let n = 0;
  const targets = [500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1900];
  // vòng 1: cắt sát + làm nét (hiệu quả nhất với ảnh hơi nhòe); vòng 2: không làm nét
  for (const sharp of [true, false]) {
    let n = 0;
    for (const cd of cands) {
      onProgress?.((sharp ? 0.3 : 0.65) + 0.35 * (n++ / cands.length)); await new Promise((r) => setTimeout(r, 0));
      for (const m of [1.5, 1.2, 1.9]) {
        const s = cd.size * m;
        for (const target of targets) { const hit = await attempt(cd.x - s / 2, cd.y - s / 2, s, s, target, true, sharp); if (hit) return hit; }
      }
      if (Date.now() - t0 > 25000) return null;
    }
  }
  return null;
}

/** Các vị trí có thể là mã QR (x, y, kích thước theo ảnh gốc), mạnh nhất trước. */
export function findQrCandidates(bmp: ImageBitmap): { x: number; y: number; size: number; score: number }[] {
  const k = 800 / Math.max(bmp.width, bmp.height), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(bmp, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
  const mag = new Float32Array(w * h), hist = new Uint32Array(2048);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = g[i + 1] - g[i - 1], gy = g[i + w] - g[i - w], m = Math.abs(gx) + Math.abs(gy);
    mag[i] = m; hist[Math.min(2047, Math.round(m))]++;
  }
  let acc = 0, thr = 0; const goal = w * h * 0.85; for (let v = 0; v < 2048; v++) { acc += hist[v]; if (acc >= goal) { thr = v; break; } }
  // ảnh tích phân của bản đồ cạnh nhị phân → mật độ cạnh trong cửa sổ vuông
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += mag[y * w + x] > thr ? 1 : 0; ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row; } }
  const box = (x0: number, y0: number, s: number) => ii[(y0 + s) * (w + 1) + x0 + s] - ii[y0 * (w + 1) + x0 + s] - ii[(y0 + s) * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
  const out: { x: number; y: number; size: number; score: number }[] = [];
  for (const frac of [0.05, 0.08, 0.12]) {
    const s = Math.max(8, Math.round(800 * frac)), best: { d: number; x: number; y: number }[] = [];
    for (let y = 0; y + s <= h; y += 2) for (let x = 0; x + s <= w; x += 2) best.push({ d: box(x, y, s) / (s * s), x, y });
    best.sort((a, b) => b.d - a.d);
    const taken: { x: number; y: number }[] = [];
    for (const b of best) {
      if (taken.length >= 3) break;
      if (taken.some((t) => Math.abs(t.x - b.x) < s && Math.abs(t.y - b.y) < s)) continue;
      taken.push(b); out.push({ x: (b.x + s / 2) / k, y: (b.y + s / 2) / k, size: s / k, score: b.d });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 9);
}
/** Đọc QR từ một khung hình video (camera). */
export async function decodeQrFromVideo(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<string | null> {
  if (!video.videoWidth) return null;
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(video, 0, 0);
  return readData(ctx.getImageData(0, 0, canvas.width, canvas.height));
}
