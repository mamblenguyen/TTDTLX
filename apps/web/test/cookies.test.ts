import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSetCookie } from '../lib/cookies.ts';

test('parseSetCookie: cookie phiên httpOnly do API cấp', () => {
  const c = parseSetCookie('dtlx_token=abc.def; Max-Age=43200; Path=/; Expires=Mon, 30 Nov 2026 20:00:00 GMT; HttpOnly; Secure; SameSite=Lax')!;
  assert.equal(c.name, 'dtlx_token'); assert.equal(c.value, 'abc.def'); assert.equal(c.path, '/');
  assert.equal(c.httpOnly, true); assert.equal(c.secure, true); assert.equal(c.sameSite, 'lax'); assert.equal(c.maxAge, 43200);
  assert.equal(c.expires?.toISOString(), '2026-11-30T20:00:00.000Z');
});

test('parseSetCookie: giá trị chứa dấu = được giữ nguyên; thuộc tính lạ bị bỏ qua', () => {
  const c = parseSetCookie('a=b=c; Priority=High; SameSite=None')!;
  assert.equal(c.value, 'b=c'); assert.equal(c.sameSite, 'none'); assert.equal(c.httpOnly, undefined);
});

test('parseSetCookie: chuỗi hỏng trả về null', () => {
  assert.equal(parseSetCookie(''), null); assert.equal(parseSetCookie('khongcodaubang'), null);
});
