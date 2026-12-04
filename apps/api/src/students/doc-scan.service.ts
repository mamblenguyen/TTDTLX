import { BadRequestException, Body, Controller, Injectable, Logger, OnModuleDestroy, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { tmpdir } from 'os';
import { join } from 'path';
import { OfficeOnly } from '../auth/decorators';
import { ScanFields, parseCccd, parseCccdQr, parseGplx, vetOcrCccd } from '../common/doc-scan';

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
  private recognize(buf: Buffer): Promise<{ text: string; confidence: number }> {
    const run = async () => { const w = await this.getWorker(); const r = await w.recognize(buf); return { text: String(r.data.text ?? ''), confidence: Math.round(Number(r.data.confidence) || 0) }; };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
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
      try { const r = await this.recognize(f.buffer); parts.push(parse(r.text)); confs.push(r.confidence); }
      catch (e: any) { this.log.warn(`OCR lỗi: ${e?.message ?? e}`); throw new BadRequestException('Không đọc được ảnh này. Hãy chụp lại rõ nét, đủ sáng, thấy đủ bốn góc giấy tờ.'); }
    }
    // `alt`: các ảnh là CÙNG MỘT mặt xoay theo nhiều hướng (ảnh chụp ngang/ngược): chọn hướng đọc được nhiều thông tin tin cậy nhất
    if (alt && kind === 'cccd' && parts.length > 1) {
      const score = (i: number) => Object.keys(vetOcrCccd(parts[i], confs[i])).length * 1000 + confs[i];
      const best = parts.map((_, i) => i).sort((a, b) => score(b) - score(a))[0];
      parts.splice(0, parts.length, parts[best]); confs.splice(0, confs.length, confs[best]);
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
