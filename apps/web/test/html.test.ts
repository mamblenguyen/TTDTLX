// Chạy: npm test -w apps/web  (Node ≥ 22: node --test với --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dmy, esc, jsonAttr, numberFormat, url, vnDatesHtml } from '../lib/qldt/html.ts';

test('esc giống esc_html của WordPress', () => {
  assert.equal(esc(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#039;Jerry&#039;&lt;/a&gt;');
  assert.equal(esc(null), ''); assert.equal(esc(0), '0');
});

test('url(): /admin, /admin/<slug>, giữ tham số rỗng, bỏ null, slug được làm sạch', () => {
  assert.equal(url('dashboard'), '/admin'); assert.equal(url(), '/admin');
  assert.equal(url('hoc-vien', { q: 'Nguyễn A', page: 2, x: '', y: null, z: undefined, n: 0 }), '/admin/hoc-vien?q=Nguy%E1%BB%85n%20A&page=2&x=&n=0');
  assert.equal(url('Lich-Hoc/../x'), '/admin/lich-hocx');
});

test('vnDatesHtml: đổi ngày trong văn bản, giữ nguyên trong thuộc tính, script, textarea, title', () => {
  assert.equal(vnDatesHtml('<td>2026-10-30</td>'), '<td>30/10/2026</td>');
  assert.equal(vnDatesHtml('<td>2026-10-30 08:15:00</td>'), '<td>30/10/2026 08:15:00</td>');
  assert.equal(vnDatesHtml('<input type="date" value="2026-10-30"><p>Từ 2026-01-02 đến 2026-12-31</p>'), '<input type="date" value="2026-10-30"><p>Từ 02/01/2026 đến 31/12/2026</p>');
  assert.equal(vnDatesHtml('<script>var d="2026-10-30";</script><textarea>2026-10-30</textarea><title>2026-10-30</title>'), '<script>var d="2026-10-30";</script><textarea>2026-10-30</textarea><title>2026-10-30</title>');
  assert.equal(vnDatesHtml('<b>12026-10-300</b><b>2026-13-01</b><b>a/2026-10-30</b>'), '<b>12026-10-300</b><b>2026-13-01</b><b>a/2026-10-30</b>'); // không phải ngày đứng riêng
  assert.equal(vnDatesHtml(''), '');
});

test('numberFormat, dmy, jsonAttr', () => {
  assert.equal(numberFormat(14500000), '14,500,000'); assert.equal(numberFormat(1234.5, 2), '1,234.50'); assert.equal(numberFormat(NaN as any), '0');
  assert.equal(dmy('2026-10-30'), '30/10/2026'); assert.equal(dmy('2026-10-30T12:00:00Z'), '30/10/2026'); assert.equal(dmy(''), ''); assert.equal(dmy('abc'), '');
  assert.equal(jsonAttr(['Đang học', 'a"b']), '[&quot;Đang học&quot;,&quot;a\\&quot;b&quot;]');
});
