import { BadRequestException, Body, Controller, Injectable, Logger, OnModuleDestroy, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { tmpdir } from 'os';
import { join } from 'path';
import { OfficeOnly } from '../auth/decorators';
import { ScanFields, cccdFromNumber, parseCccd, parseCccdQr, parseGplx, vetOcrCccd } from '../common/doc-scan';

const MAX_FILES = 3, MAX_BYTES = 10 * 1024 * 1024, TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Gộp kết quả nhiều ảnh: trường nào đọc được trước (theo thứ tự ảnh) thì giữ. */
const merge = (parts: ScanFields[]): ScanFields => parts.reduce((a, p) => ({ ...p, ...a }), {} as ScanFields);

/**
 * Đọc chữ trên ảnh CCCD / GPLX bằng Tesseract chạy ngay trên máy chủ (dữ liệu tiếng Việt kèm sẵn trong dự án, ảnh KHÔNG gửi ra ngoài).
 * Kết quả chỉ để điền sẵn vào form; người nhập vẫn kiểm tra trước khi lưu.
 */
@Injectable()
export class DocScanService implements OnModuleDestroy {
  private log = new Logger('DocScan');
  private worker: Promise<any> | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  private getWorker() {
    this.worker ??= (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('vie', 1, { langPath: join(__dirname, '..', '..', 'assets', 'ocr'), gzip: false, cachePath: join(tmpdir(), 'ttdtlx-ocr') });
    })().catch((e) => { this.worker = null; throw e; });
    return this.worker;
  }
  /** Đọc chữ từ một ảnh; các ảnh được xử lý lần lượt để không quá tải máy chủ. */
  private recognize(buf: Buffer, digits = false): Promise<{ text: string; confidence: number; so?: string }> {
    const run = async () => {
      const w = await this.getWorker(); const r = await w.recognize(buf);
      let so: string | undefined;
      if (digits) so = await this.rereadNumber(w, buf, r.data.words ?? []).catch(() => undefined);
      return { text: String(r.data.text ?? ''), confidence: Math.round(Number(r.data.confidence) || 0), so };
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  /**
   * Đọc lại RIÊNG dòng số CCCD (chỉ nhận chữ số, một dòng): chữ số 1/4/7 hay bị lẫn khi đọc cả ảnh nhưng đọc riêng dòng số thì ổn định hơn nhiều.
   * Trả số 12 chữ số hợp lệ (mã tỉnh, thế kỷ/giới tính) hoặc undefined.
   */
  private async rereadNumber(w: any, buf: Buffer, words: any[]): Promise<string | undefined> {
    const nd = (x: any) => String(x?.text ?? '').replace(/\D/g, '').length;
    const cand = words.filter((x) => nd(x) >= 9 && x.bbox).sort((a, b) => nd(b) - nd(a))[0];
    if (!cand) return undefined;
    const b = cand.bbox, pad = Math.round((b.y1 - b.y0) * 0.35);
    const rectangle = { left: Math.max(0, b.x0 - pad), top: Math.max(0, b.y0 - pad), width: b.x1 - b.x0 + 2 * pad, height: b.y1 - b.y0 + 2 * pad };
    try {
      await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
      const r = await w.recognize(buf, { rectangle });
      const so = String(r.data.text ?? '').replace(/\D/g, '');
      return cccdFromNumber(so) ? so : undefined;
    } finally { await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '3' }); }
  }

  async scan(kind: string, files: { buffer: Buffer; mimetype: string; size: number; originalname?: string }[], qr = '', alt = false) {
    if (kind !== 'cccd' && kind !== 'gplx') throw new BadRequestException('Loại giấy tờ không hợp lệ (cccd hoặc gplx).');
    files = files ?? [];
    if (!files.length && !(kind === 'cccd' && qr)) throw new BadRequestException('Chưa chọn ảnh giấy tờ.');
    if (files.length > (alt ? 4 : MAX_FILES)) throw new BadRequestException(`Tối đa ${alt ? 4 : MAX_FILES} ảnh mỗi lần quét.`);
    for (const f of files) {
      if (!TYPES.includes(f.mimetype)) throw new BadRequestException('Chỉ quét được ảnh JPG, PNG hoặc WebP (không quét PDF).');
      if (f.size > MAX_BYTES) throw new BadRequestException('Ảnh quá lớn (tối đa 10 MB).');
    }
    const parse = kind === 'cccd' ? parseCccd : parseGplx, parts: ScanFields[] = [], confs: number[] = [];
    for (const f of files) {
      try { const r = await this.recognize(f.buffer, kind === 'cccd'); const pf = parse(r.text); if (r.so) pf.so = r.so; parts.push(pf); confs.push(r.confidence); }
      catch (e: any) { this.log.warn(`OCR lỗi: ${e?.message ?? e}`); throw new BadRequestException('Không đọc được ảnh này. Hãy chụp lại rõ nét, đủ sáng, thấy đủ bốn góc giấy tờ.'); }
    }
    // `alt`: các ảnh là CÙNG MỘT mặt (nhiều ngưỡng tách chữ / hướng xoay): lấy bản đọc tốt nhất làm gốc, rồi với mỗi trường
    // bỏ phiếu giữa các bản KHÁC có cùng số CCCD (cùng hướng, kiểm chéo bằng số); hòa phiếu thì theo bản tốt nhất
    if (alt && kind === 'cccd' && parts.length > 1) {
      const vet = parts.map((p, i) => vetOcrCccd(p, confs[i]));
      const score = (i: number) => Object.keys(vet[i]).length * 1000 + confs[i];
      const order = parts.map((_, i) => i).sort((a, b) => score(b) - score(a)), best = order[0];
      const same = vet[best].so ? order.filter((i) => vet[i].so === vet[best].so) : [best];
      const base = { ...parts[best] } as Record<string, string | undefined>;
      for (const k of new Set(same.flatMap((i) => Object.keys(vet[i])))) {
        const tally = new Map<string, number>();
        for (const i of same) { const v = (vet[i] as Record<string, string | undefined>)[k]; if (v) tally.set(v, (tally.get(v) ?? 0) + 1); }
        let win = '', n = 0; for (const [v, c] of tally) if (c > n) { win = v; n = c; }   // Map giữ thứ tự thêm vào: bản tốt nhất đứng trước
        if (win) base[k] = win;
      }
      parts.splice(0, parts.length, base as ScanFields); confs.splice(0, confs.length, confs[best]);
    }
    const confidence = confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 100;
    let fields = merge(parts), source: 'qr' | 'ocr' = 'ocr', message = '';
    if (kind === 'cccd') {
      const q = parseCccdQr(qr);
      if (q) {   // mã QR chính xác: dùng làm gốc; chữ đọc được chỉ bổ sung nơi cấp
        source = 'qr'; fields = { ...q, ...(fields.noi_cap ? { noi_cap: fields.noi_cap } : {}) };
        message = 'Đã đọc mã QR trên CCCD (chính xác). Hãy kiểm tra lại các ô trước khi lưu.';
      } else {
        fields = vetOcrCccd(fields, confidence);
        message = Object.keys(fields).length ? 'Không đọc được mã QR nên chỉ điền được phần đọc chắc chắn từ chữ; các ô còn lại hãy nhập tay. Muốn điền đủ và chính xác: chụp lại cho thấy rõ từng ô của mã QR (chạm để lấy nét), hoặc quét mã QR bằng camera.' : 'Ảnh chưa đủ rõ để đọc tự động (không thấy mã QR rõ nét). Hãy chụp lại ở chỗ sáng, giữ yên máy, chạm vào mã QR để lấy nét; hoặc bấm quét mã QR bằng camera; hoặc nhập tay các ô bên dưới (ảnh vẫn được lưu vào hồ sơ).';
      }
    } else message = Object.keys(fields).length ? `Đã đọc được ${Object.keys(fields).length} thông tin từ chữ trên GPLX (có thể sai): hãy đối chiếu từng ô với giấy tờ trước khi lưu.` : 'Không đọc được thông tin nào từ ảnh. Hãy chụp lại rõ nét hơn hoặc nhập tay.';
    const found = Object.keys(fields).length;
    return { fields, confidence, found, source, message };
  }
  async onModuleDestroy() { try { await (await this.worker)?.terminate(); } catch { /* bỏ qua */ } }
}

@Controller('doc-scan')
@OfficeOnly()
export class DocScanController {
  constructor(private s: DocScanService) {}
  @Post() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: MAX_BYTES, files: 4 } }))
  scan(@Body() b: any, @UploadedFiles() files: any[]) { return this.s.scan(String(b?.kind ?? ''), files ?? [], String(b?.qr ?? '').slice(0, 1000), b?.alt === '1'); }
}
