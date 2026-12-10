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
    expect(r.url).toMatch(/^https:\/\/admin\.example\.test\/admin\/dang-ky-thuc-hanh\?t=/);
    expect(expDate(r.exp)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(sanThoLinkUrl(5, S, '').url).toBe('');
  });
});
