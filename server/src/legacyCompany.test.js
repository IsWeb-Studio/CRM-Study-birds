import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreLegacyDefaultCompany} from './legacyCompany.js';

test('restores missing legacy company metadata without changing existing records or identities', () => {
  const db = {companies: [], users: [{id: 'admin', companyId: 'company-default'}], students: [{id: 'student', companyId: 'company-default'}], websiteRecordLinks: [{localId: 'student', websiteId: 'remote', companyId: 'company-default'}]};
  const before = structuredClone(db);
  assert.equal(restoreLegacyDefaultCompany(db, {createdAt: '2026-12-31T00:00:00Z'}), true);
  const {companies, ...unchanged} = db;
  const {companies: ignored, ...original} = before;
  assert.deepEqual(unchanged, original);
  assert.deepEqual(companies, [{id: 'company-default', name: 'Study Birds CRM', slug: 'default-company', status: 'active', createdAt: '2026-12-31T00:00:00Z'}]);
  assert.equal(restoreLegacyDefaultCompany(db), false);
  assert.deepEqual(db.companies, companies);
});

test('existing companies and non-default orphaned tenants are never overwritten or reassigned', () => {
  for (const db of [
    {companies: [{id: 'existing'}], users: [{companyId: 'company-default'}]},
    {companies: [], users: [{companyId: 'other-company'}]},
    {companies: [], websiteSyncSettings: {'other-company': {}}},
    {companies: [], websiteSyncResults: {'other-company': {}}},
  ]) {
    const before = structuredClone(db);
    assert.equal(restoreLegacyDefaultCompany(db), false);
    assert.deepEqual(db, before);
  }
});

test('fresh legacy databases can initialize the default company, while invalid metadata fails closed', () => {
  for (const db of [{}, {companies: []}]) {
    assert.equal(restoreLegacyDefaultCompany(db), true);
    assert.equal(db.companies[0].id, 'company-default');
  }
  assert.throws(() => restoreLegacyDefaultCompany({companies: {}}), /Invalid company metadata/);
});
