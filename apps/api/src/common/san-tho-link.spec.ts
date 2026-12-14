import { checkSanThoToken, expDate, makeSanThoToken, sanThoLinkUrl } from './san-tho-link';

const S = 'khoa-bi-mat-thu-nghiem-dai-hon-32-ky-tu';
const DAY = 86400e3, T0 = Date.UTC(2026, 11, 10, 3, 0, 0);

describe('san-tho-link', () => {
  it('tạo rồi kiểm tra lại đúng học viên', () => {
    const { token } = makeSanThoToken(123, S, T0);
    const r = checkSanThoToken(token, S, T0 + DAY);
    expect(r).toMatchObject({ ok: true, studentId: 123 });
  });
  it('hết hạn sau 14 ngày; còn hạn ở ngày cuối', () => {
    const { token } = makeSanThoToken(7, S, T0);
    expect(checkSanThoToken(token, S, T0 + 13 * DAY).ok).toBe(true);
    expect(checkSanThoToken(token, S, T0 + 15 * DAY)).toEqual({ ok: false, reason: 'expired' });
  });
  it('sai khóa, sửa số học viên, sửa hạn, rác → không hợp lệ', () => {
    const { token } = makeSanThoToken(7, S, T0), [id, exp, sig] = token.split('.');
    expect(checkSanThoToken(token, 'khoa-khac', T0)).toEqual({ ok: false, reason: 'invalid' });
    expect(checkSanThoToken(`${(8).toString(36)}.${exp}.${sig}`, S, T0).ok).toBe(false);
    expect(checkSanThoToken(`${id}.${(parseInt(exp, 36) + 100).toString(36)}.${sig}`, S, T0).ok).toBe(false);
    for (const bad of ['', 'abc', '..', 'a.b.c', undefined, null, `${id}.${exp}.${sig}x`]) expect(checkSanThoToken(bad, S, T0).ok).toBe(false);
  });
  it('địa chỉ đầy đủ và ngày hết hạn; thiếu WEB_ORIGIN thì rỗng', () => {
    const r = sanThoLinkUrl(5, S, 'https://admin.example.test/, https://khac');
    expect(r.url).toMatch(/^https:\/\/admin\.example\.test\/admin\/dang-ky-san-tho\?t=/);
    expect(expDate(r.exp)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sanThoLinkUrl(5, S, '').url).toBe('');
  });
});

import { createHmac } from 'crypto';
import { makeConfirmToken, parseConfirmToken, verifyConfirmToken } from './theory';
describe('mã link chỉ gồm chữ và số', () => {
  const oldSig = (id: number, exp: number) => createHmac('sha256', S).update(`san-tho-link:${id}:${exp}`).digest('base64url').slice(0, 24);
  it('mã MỚI không bao giờ có - hoặc _ (kiểm tra 3.000 học viên) và vẫn kiểm tra được', () => {
    for (let id = 1; id <= 3000; id++) {
      const { token } = makeSanThoToken(id, S, T0);
      expect(token).toMatch(/^[0-9a-z]+\.[0-9a-z]+\.[A-Za-z0-9]{24}$/);
      expect(checkSanThoToken(token, S, T0)).toMatchObject({ ok: true, studentId: id });
    }
  });
  it('mã CŨ (chữ ký có - hoặc _) đã gửi cho học viên vẫn dùng được đến hết hạn', () => {
    let seen = 0;
    for (let id = 1; id <= 400 && seen < 5; id++) {
      const { token, exp } = makeSanThoToken(id, S, T0), s = oldSig(id, exp);
      if (!/[-_]/.test(s)) continue;
      seen++;
      const [a, b] = token.split('.');
      expect(checkSanThoToken(`${a}.${b}.${s}`, S, T0)).toMatchObject({ ok: true, studentId: id });
      expect(checkSanThoToken(`${a}.${b}.${s.slice(0, -1)}`, S, T0).ok).toBe(false);   // thiếu ký tự cuối (đúng lỗi bị cắt link) vẫn không hợp lệ
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('mã xác nhận lý thuyết: mới chỉ chữ và số, cũ vẫn kiểm tra được', () => {
    const at = '2026-12-14T01:02:03.000Z';
    for (let id = 1; id <= 2000; id++) {
      const t = makeConfirmToken(id, at, S);
      expect(t).toMatch(/^[0-9a-z]+\.[A-Za-z0-9]{24}$/);
      expect(verifyConfirmToken(parseConfirmToken(t), at, S)).toBe(true);
    }
    for (let id = 1; id <= 400; id++) {
      const old = createHmac('sha256', S).update(`theory-confirm:${id}:${at}`).digest('base64url').slice(0, 24);
      if (/[-_]/.test(old)) { expect(verifyConfirmToken(parseConfirmToken(`${id.toString(36)}.${old}`), at, S)).toBe(true); return; }
    }
    throw new Error('không tìm thấy mã cũ có - hoặc _');
  });
});
