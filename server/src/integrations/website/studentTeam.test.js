import test from 'node:test';
import assert from 'node:assert/strict';
import { mountStudentTeam } from './studentTeam.js';
const id = '111111111111111111111111', member = '222222222222222222222222';
function harness(students = [{ id: 'local', companyId: 'company', websiteSource: { id } }], failure) {
  const routes = {}, calls = [];
  const app = Object.fromEntries(['get','put'].map(method => [method, (path, ...handlers) => { routes[method] = handlers; }]));
  mountStudentTeam(app, { client: { request: async (...args) => { calls.push(args); if (failure) throw failure; return { members: [{ _id: member }], candidates: [], canEdit: true }; } }, allowModule: () => (req, res, next) => next(), readDb: async () => ({ students }) });
  async function run(method, body = { memberIds: [member] }, user = { role: 'admin', companyId: 'company' }) {
    const req = { user, params: { id: 'local' }, body };
    const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(key, value) { this.headers[key] = value; return this; }, json(data) { this.body = data; return this; } };
    const handlers = routes[method];
    async function dispatch(index) { if (handlers[index]) return handlers[index](req, res, () => dispatch(index + 1)); }
    await dispatch(0); return res;
  }
  return { run, calls };
}
test('team routes resolve explicit linked website account and propagate errors', async () => {
  const old = process.env.STUDY_BIRDS_ALLOW_WRITES;
  try {
    process.env.STUDY_BIRDS_ALLOW_WRITES = 'true';
    const h = harness();
    assert.equal((await h.run('get')).headers['Cache-Control'], 'no-store');
    await h.run('put');
    assert.deepEqual(h.calls[1], [`/crm/students/${id}/support-team`, { method: 'PUT', body: { memberIds: [member] } }]);
    const denied = harness();
    assert.equal((await denied.run('put', undefined, { role: 'consultant', companyId: 'company' })).statusCode, 403);
    assert.equal(denied.calls.length, 0);
    await assert.rejects(harness().run('put', { memberIds: [member, member] }), { status: 400 });
    await assert.rejects(harness().run('put', { memberIds: ['local-crm-id'] }), { status: 400 });
    await assert.rejects(harness().run('get', undefined, { role: 'admin', companyId: 'another' }), { status: 404 });
    await assert.rejects(harness([{ id: 'local', companyId: 'company' }]).run('get'), { status: 409 });
    await assert.rejects(harness(undefined, Object.assign(new Error('Website rejected assignment'), { status: 403 })).run('put'), { status: 403 });
    process.env.STUDY_BIRDS_ALLOW_WRITES = 'false';
    const blocked = harness(); await assert.rejects(blocked.run('put'), { status: 403 }); assert.equal(blocked.calls.length, 0);
  } finally { if (old === undefined) delete process.env.STUDY_BIRDS_ALLOW_WRITES; else process.env.STUDY_BIRDS_ALLOW_WRITES = old; }
});
