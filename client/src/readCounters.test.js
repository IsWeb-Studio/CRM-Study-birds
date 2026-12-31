import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmedReadCounters} from './readCounters.js';
test('confirmed acknowledgements decrement once, preserve other sections, and never go negative', () => {
  const summary = {resources: {leads: {unread: 1, total: 115}, support: {unread: 3}}, errors: {programs: 'offline'}};
  const snapshot = {resource: 'leads', id: 'one', version: 'v1', unread: true};
  const next = confirmedReadCounters(summary, [snapshot, snapshot, {...snapshot, id: 'two'}]);
  assert.equal(next.resources.leads.unread, 0);
  assert.equal(next.resources.leads.total, 115);
  assert.equal(next.resources.support.unread, 3);
  assert.deepEqual(next.errors, summary.errors);
  assert.equal(summary.resources.leads.unread, 1);
});
test('server batch counters retain newer unread updates and acknowledged items do not decrement twice', () => {
  const summary = {resources: {students: {unread: 3}}};
  const next = confirmedReadCounters(summary, [{resource: 'students', id: 'one', version: 'v1', unread: false}], {students: {unread: 1}});
  assert.equal(next.resources.students.unread, 1);
});
