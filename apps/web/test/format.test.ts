import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badgeText, dmy, numberFormat, vnDates, weekdayOf } from '../lib/format.ts';

test('dmy và vnDates đổi ngày ISO sang dd/mm/yyyy', () => {
  assert.equal(dmy('2026-11-30'), '30/11/2026'); assert.equal(dmy('2026-11-30 08:00'), '30/11/2026'); assert.equal(dmy(''), ''); assert.equal(dmy('abc'), '');
  assert.equal(vnDates('2026-12-03 15:00–16:00 · B-01'), '03/12/2026 15:00–16:00 · B-01');
  assert.equal(vnDates('mã 12026-12-031 giữ nguyên'), 'mã 12026-12-031 giữ nguyên'); assert.equal(vnDates('2026-13-40'), '2026-13-40');
});

test('numberFormat, badgeText, weekdayOf', () => {
  assert.equal(numberFormat(24900652), '24,900,652'); assert.equal(numberFormat(1.25, 1), '1.3'); assert.equal(numberFormat(NaN), '0');
  assert.equal(badgeText(7), '7'); assert.equal(badgeText(100), '99+');
  assert.equal(weekdayOf('2026-11-30'), 'Thứ Hai'); assert.equal(weekdayOf('2026-11-29'), 'Chủ nhật');
});
