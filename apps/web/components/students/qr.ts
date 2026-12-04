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
  // [x, y, w, h] theo tỷ lệ ảnh: cả ảnh, rồi từng góc/nửa ảnh
  const regions: [number, number, number, number][] = [[0, 0, 1, 1], [0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.6], [0, 0.4, 0.5, 0.6], [0.5, 0.4, 0.5, 0.6], [0, 0, 1, 0.5], [0, 0.5, 1, 0.5], [0.15, 0.15, 0.7, 0.7]];
  const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true })!;
  for (const [rx, ry, rw, rh] of regions) {
    const sx = Math.round(rx * W), sy = Math.round(ry * H), sw = Math.round(rw * W), sh = Math.round(rh * H);
    for (const target of [1000, 1600]) {
      const k = Math.min(2.5, target / Math.max(sw, sh));
      c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const hit = scanData(ctx.getImageData(0, 0, c.width, c.height)); if (hit) return hit;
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
