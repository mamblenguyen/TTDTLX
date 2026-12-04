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
async function readData(img: ImageData): Promise<string | null> {
  const { readBarcodes } = await load();
  const r = await readBarcodes(img, { formats: ['QRCode'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 1 });
  const hit = r.find((x) => x.isValid && x.text);
  return hit ? hit.text : null;
}
const MAX_SIDE = 4200;

/** Đọc QR từ một ảnh: cả ảnh ở nhiều mức phóng to, rồi từng vùng (mã nhỏ trên ảnh lớn). Null nếu không thấy. */
export async function decodeQrFromImage(file: Blob): Promise<string | null> {
  const bmp = await createImageBitmap(file);
  if ('BarcodeDetector' in window) {
    try { const d = new (window as any).BarcodeDetector({ formats: ['qr_code'] }); const r = await d.detect(bmp); if (r?.[0]?.rawValue) return r[0].rawValue as string; } catch { /* dùng ZXing */ }
  }
  const W = bmp.width, H = bmp.height, c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!, t0 = Date.now();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const attempt = async (sx: number, sy: number, sw: number, sh: number, k: number): Promise<string | null> => {
    sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy)); sw = Math.min(W - sx, Math.round(sw)); sh = Math.min(H - sy, Math.round(sh));
    if (sw < 40 || sh < 40) return null;
    k = Math.min(k, MAX_SIDE / Math.max(sw, sh));
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return readData(ctx.getImageData(0, 0, c.width, c.height));
  };
  // 1) cả ảnh: gốc rồi phóng 2×, 3×, 4× (ảnh nhỏ cần phóng to mới thấy rõ từng ô QR)
  for (const k of [1, 2, 3, 4]) { const hit = await attempt(0, 0, W, H, k); if (hit) return hit; }
  // 2) các vùng lớn rồi cửa sổ nhỏ dần, tối đa ~10 giây
  const regions: [number, number, number, number][] = [[0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.6], [0, 0.4, 0.5, 0.6], [0.5, 0.4, 0.5, 0.6], [0, 0, 1, 0.5], [0, 0.5, 1, 0.5]];
  for (const [rx, ry, rw, rh] of regions) for (const k of [1.5, 3]) { const hit = await attempt(rx * W, ry * H, rw * W, rh * H, k); if (hit) return hit; }
  for (const frac of [0.4, 0.28]) {
    const win = Math.min(W, H) * frac * 1.6, step = win / 2;
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
      if (Date.now() - t0 > 10000) return null;
      const hit = await attempt(x, y, win, win, 3); if (hit) return hit;
    }
  }
  return null;
}
/** Đọc QR từ một khung hình video (camera). */
export async function decodeQrFromVideo(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<string | null> {
  if (!video.videoWidth) return null;
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(video, 0, 0);
  return readData(ctx.getImageData(0, 0, canvas.width, canvas.height));
}
