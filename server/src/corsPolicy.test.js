import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cors from 'cors';
import { corsOriginPolicy } from './corsPolicy.js';

test('CRM CORS accepts both custom-domain forms and the existing Vercel client', async () => {
  const origins = ['https://studybirdscrm.com', 'https://www.studybirdscrm.com', 'https://crm-study-birds-rho.vercel.app'];
  const app = express();
  app.use(cors({ origin: corsOriginPolicy(` ${origins.map(value => `${value}/`).join(', ')} `), credentials: true }));
  app.get('/api/me', (_req, res) => res.status(401).json({ message: 'Authentication required' }));
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/me`;
    for (const origin of origins) {
      const response = await fetch(url, { headers: { Origin: origin } });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    }
    for (const origin of ['https://studybirdscrm.com.evil.example', 'https://evil.example', 'null']) {
      const response = await fetch(url, { headers: { Origin: origin } });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
    }
    assert.equal((await fetch(url)).status, 401);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('legacy single-origin and unconfigured development behavior remain compatible', () => {
  assert.equal(corsOriginPolicy(''), true);
  const policy = corsOriginPolicy('https://studybirdscrm.com/');
  policy('https://studybirdscrm.com', (error, allowed) => { assert.equal(error, null); assert.equal(allowed, true); });
  policy('https://elsewhere.example', (error, allowed) => { assert.equal(error, null); assert.equal(allowed, false); });
});
