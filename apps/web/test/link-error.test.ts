import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkError, LINK_INVALID } from '../lib/link-error.ts';

test('giữ nguyên câu tiếng Việt do hệ thống viết', () => {
  assert.equal(linkError({ message: 'Liên kết đã hết hạn.' }), 'Liên kết đã hết hạn.');
});
test('lỗi kỹ thuật thô được thay bằng câu thân thiện', () => {
  assert.equal(linkError({ message: 'Cannot GET /api/san-tho-public/?cat=duong_truong' }), LINK_INVALID);
  assert.equal(linkError({ message: 'Cannot POST /api/theory/c/' }), LINK_INVALID);
  assert.equal(linkError({ message: 'lỗi tại /api/x' }), LINK_INVALID);
});
test('thiếu nội dung hoặc dữ liệu rỗng thì dùng câu mặc định', () => {
  assert.equal(linkError(undefined), LINK_INVALID);
  assert.equal(linkError({}), LINK_INVALID);
  assert.equal(linkError({ message: '  ' }), LINK_INVALID);
});
test('message dạng mảng lấy phần tử đầu', () => {
  assert.equal(linkError({ message: ['Mã không đúng'] }), 'Mã không đúng');
});
