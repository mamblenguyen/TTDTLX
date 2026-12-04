import jsQR from 'jsqr';

/** Đọc mã QR từ một khung ảnh (canvas/ImageData); null nếu không thấy. */
function scanData(img: ImageData): string | null {
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return r?.data ? r.data : null;
}
/** Thử đọc QR ở nhiều vùng và tỷ lệ của một ảnh (mã QR trên CCCD khá nhỏ nên cắt phóng to từng vùng). */
export async function decodeQrFromImage(file: Blob): Promise<string | null> {
  const bmp = await createImageBitmap(file);
  if ('BarcodeDetector' in window) {
    try { const d = new (window as any).BarcodeDetector({ formats: ['qr_code'] }); const r = await d.detect(bmp); if (r?.[0]?.rawValue) return r[0].rawValue as string; } catch { /* dùng jsQR */ }
  }
  const W = bmp.width, H = bmp.height;
  const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!, t0 = Date.now();
  /** Cắt một vùng, phóng to, kéo giãn độ tương phản rồi đọc. */
  const tryRegion = (sx: number, sy: number, sw: number, sh: number, target: number, stretch: boolean): string | null => {
    sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy)); sw = Math.min(W - sx, Math.round(sw)); sh = Math.min(H - sy, Math.round(sh));
    if (sw < 40 || sh < 40) return null;
    const k = Math.min(3, target / Math.max(sw, sh));
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    if (stretch) {   // thang xám + kéo giãn tương phản: ảnh chụp thiếu sáng, bóng mờ
      const d = img.data; let lo = 255, hi = 0;
      for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; d[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
      const span = Math.max(40, hi - lo);
      for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span)); d[i] = d[i + 1] = d[i + 2] = v; }
    }
    return scanData(img);
  };
  // 1) cả ảnh và các vùng lớn
  const regions: [number, number, number, number][] = [[0, 0, 1, 1], [0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.6], [0, 0.4, 0.5, 0.6], [0.5, 0.4, 0.5, 0.6], [0, 0, 1, 0.5], [0, 0.5, 1, 0.5], [0.15, 0.15, 0.7, 0.7]];
  for (const stretch of [false, true]) for (const [rx, ry, rw, rh] of regions) for (const target of [1000, 1600]) { const hit = tryRegion(rx * W, ry * H, rw * W, rh * H, target, stretch); if (hit) return hit; }
  // 2) cửa sổ trượt nhỏ dần (mã QR nhỏ trên ảnh lớn), tối đa ~8 giây
  for (const frac of [0.4, 0.28, 0.2]) {
    const win = Math.min(W, H) * frac * 1.6, step = win / 2;
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
      if (Date.now() - t0 > 8000) return null;
      const hit = tryRegion(x, y, win, win, 900, false) ?? tryRegion(x, y, win, win, 900, true); if (hit) return hit;
    }
  }
  return null;
}
/** Đọc QR từ một khung hình video (camera). */
export async function decodeQrFromVideo(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<string | null> {
  if (!video.videoWidth) return null;
  if ('BarcodeDetector' in window) {
    try { const d = new (window as any).BarcodeDetector({ formats: ['qr_code'] }); const r = await d.detect(video); if (r?.[0]?.rawValue) return r[0].rawValue as string; } catch { /* dùng jsQR */ }
  }
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(video, 0, 0);
  return scanData(ctx.getImageData(0, 0, canvas.width, canvas.height));
}
