import { BadRequestException, Body, Controller, Injectable, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';

const TTL_MS = 30 * 60_000;
const MAX_BYTES = 200_000;

/**
 * Nháp biểu mẫu khi lưu lỗi (student_error → $_SESSION['dtlx_student_draft']): mỗi tài khoản giữ một nháp 30 phút,
 * lấy ra một lần. Nằm ở API (không phải Next) để dùng chung khi có nhiều tiến trình web.
 */
@Injectable()
export class DraftsService {
  private drafts = new Map<number, { id: number; action: string; values: Record<string, unknown>; at: number }>();

  private sweep(now: number) { for (const [k, v] of this.drafts) if (v.at < now - TTL_MS) this.drafts.delete(k); }

  save(u: AuthUser, b: { id?: unknown; action?: unknown; values?: unknown }, now = Date.now()) {
    const values = b.values && typeof b.values === 'object' && !Array.isArray(b.values) ? (b.values as Record<string, unknown>) : null;
    if (!values || JSON.stringify(values).length > MAX_BYTES) throw new BadRequestException('Nháp không hợp lệ.');
    this.sweep(now);
    this.drafts.set(u.accountId, { id: Number(b.id) || 0, action: String(b.action ?? '').slice(0, 20), values, at: now });
    return { ok: true };
  }

  private notes = new Map<number, { text: string; at: number }>();
  /** Thông báo hiện một lần (ví dụ mật khẩu tự sinh): lưu theo tài khoản người thao tác, lấy ra một lần, không đi qua URL. */
  saveNote(u: AuthUser, text: unknown, now = Date.now()) { this.notes.set(u.accountId, { text: String(text ?? '').slice(0, 500), at: now }); return { ok: true }; }
  takeNote(u: AuthUser, now = Date.now()) { const n = this.notes.get(u.accountId); this.notes.delete(u.accountId); return n && n.at >= now - TTL_MS ? { text: n.text } : { text: '' }; }

  /** Lấy nháp của tài khoản (xóa luôn); null nếu không có hoặc hết hạn. */
  take(u: AuthUser, now = Date.now()) {
    const d = this.drafts.get(u.accountId);
    this.drafts.delete(u.accountId);
    return d && d.at >= now - TTL_MS ? { id: d.id, action: d.action, values: d.values } : null;
  }
}

@Controller('drafts')
export class DraftsController {
  constructor(private s: DraftsService) {}
  @Post('save') save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b); }
  @Post('note-save') noteSave(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveNote(u, b?.text); }
  @Post('note-take') noteTake(@CurrentUser() u: AuthUser) { return this.s.takeNote(u); }
  @Post('take') take(@CurrentUser() u: AuthUser) { return this.s.take(u) ?? { none: true }; }
}
