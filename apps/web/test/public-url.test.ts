import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicUrl } from '../lib/public-url.ts';

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

test('sau reverse proxy: chuyển hướng về tên miền thật, không về localhost', () => {
  const r = req('http://localhost:3000/admin/dang-xuat', { 'x-forwarded-host': 'admin.example.vn', 'x-forwarded-proto': 'https', host: 'localhost:3000' });
  assert.equal(publicUrl(r, '/admin/dang-nhap').href, 'https://admin.example.vn/admin/dang-nhap');
});

test('header proxy có nhiều giá trị thì lấy giá trị đầu; thiếu x-forwarded thì dùng Host', () => {
  assert.equal(publicUrl(req('http://localhost:3000/x', { 'x-forwarded-host': 'a.vn, b.vn', 'x-forwarded-proto': 'https, http' }), '/y?z=1').href, 'https://a.vn/y?z=1');
  assert.equal(publicUrl(req('http://localhost:3000/x', { host: 'qldt.vn' }), '/y').href, 'http://qldt.vn/y');
});

test('chạy trực tiếp (không proxy): dùng địa chỉ của chính yêu cầu', () => {
  assert.equal(publicUrl(req('http://localhost:3000/admin/dang-xuat'), '/admin/dang-nhap').href, 'http://localhost:3000/admin/dang-nhap');
});
