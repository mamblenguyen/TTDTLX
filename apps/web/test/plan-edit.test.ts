import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canMove, clashes, groupStudents, moveRows, movingKeys, type EditRow } from '../lib/plan-edit.ts';

const row = (key: string, o: Partial<EditRow> = {}): EditRow => ({ key, studentId: 1, studentName: 'A', category: 'duong_truong', date: '2026-12-03', start: '07:00', end: '09:00', teacherId: 5, teacherName: 'An', vehicleId: 9, ...o });

test('đổi ngày một buổi riêng lẻ chỉ đổi đúng dòng đó', () => {
  const rows = [row('p1'), row('p2', { date: '2026-12-04' })];
  const next = moveRows(rows, 'p1', '2026-12-10');
  assert.equal(next[0].date, '2026-12-10'); assert.equal(next[1].date, '2026-12-04'); assert.equal(rows[0].date, '2026-12-03');
});

test('buổi sân thô nhóm mới: đổi ngày cho cả nhóm (mọi học viên trong buổi)', () => {
  const rows = [row('a', { studentId: 1, group: 'g1', category: 'san_tho' }), row('b', { studentId: 2, group: 'g1', category: 'san_tho' }), row('c', { studentId: 3, group: 'g2', category: 'san_tho', date: '2026-12-04' })];
  assert.deepEqual(movingKeys(rows, 'a'), ['a', 'b']); assert.deepEqual(groupStudents(rows, 'b'), [1, 2]);
  const next = moveRows(rows, 'a', '2026-12-08');
  assert.deepEqual(next.map((r) => r.date), ['2026-12-08', '2026-12-08', '2026-12-04']);
});

test('buổi ghép vào buổi đã có trong CSDL không đổi ngày ở bản xem trước', () => { assert.equal(canMove(row('x', { joinSessionId: 77 })), false); assert.equal(canMove(row('y')), true); });

test('chặn đổi sang ngày thầy đã có buổi chồng giờ trong bản xem trước', () => {
  const rows = [row('p1', { studentId: 1 }), row('p2', { studentId: 2, date: '2026-12-10', start: '08:00', end: '10:00', vehicleId: 3 })];
  const r = clashes(rows, 'p1', '2026-12-10');
  assert.ok(r.some((m) => m.startsWith('Thầy')), r.join('|'));
});

test('chặn trùng xe và trùng học viên cùng ngày; ngày trống thì cho phép', () => {
  const rows = [row('p1', { studentId: 1 }), row('p2', { studentId: 2, teacherId: 6, date: '2026-12-10', start: '07:30', end: '08:30' }), row('p3', { studentId: 1, teacherId: 7, vehicleId: 4, date: '2026-12-11', start: '13:00', end: '15:00' })];
  assert.ok(clashes(rows, 'p1', '2026-12-10').some((m) => m.startsWith('Xe')));
  assert.ok(clashes(rows, 'p1', '2026-12-11').some((m) => m.includes('tối đa một buổi')));
  assert.deepEqual(clashes(rows, 'p1', '2026-12-12'), []);
});

test('không tính xung đột với chính các dòng trong cùng buổi nhóm', () => {
  const rows = [row('a', { studentId: 1, group: 'g', category: 'san_tho' }), row('b', { studentId: 2, group: 'g', category: 'san_tho' })];
  assert.deepEqual(clashes(rows, 'a', '2026-12-09'), []);
});
