// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ login: vi.fn(), loading: false, unsupported: false }));
vi.mock('../auth.jsx', () => ({ useAuth: () => ({ login: mocks.login, loading: mocks.loading }) }));
vi.mock('../components/login/glassRain.ts', () => ({ GlassRain: class {
  constructor() { if (mocks.unsupported) throw new Error('WebGL2 unavailable'); }
  setReveal() {} refog() {} destroy() {}
} }));
import Login from './Login.jsx';

let host, root;
beforeEach(() => {
  vi.resetAllMocks(); mocks.loading = false; mocks.unsupported = false;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('Image', class { set src(value) { queueMicrotask(() => this.onload?.()); } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = () => act(async () => root.render(<Login />));
const type = async (name, value) => {
  const input = host.querySelector(`input[name="${name}"]`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
it('submits the existing CRM credentials and retains them when the server rejects login', async () => {
  mocks.login.mockRejectedValueOnce(new Error('Invalid credentials'));
  await render();
  await type('email', 'employee@example.test'); await type('password', 'Fixture!Password2027');
  await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(mocks.login).toHaveBeenCalledWith('employee@example.test', 'Fixture!Password2027');
  expect(host.querySelector('[role="alert"]').textContent).toBe('Invalid credentials');
  expect(host.querySelector('input[name="password"]').value).toBe('Fixture!Password2027');
  await act(async () => host.querySelector('.glass-eye').click());
  expect(host.querySelector('input[name="password"]').type).toBe('text');
  expect(mocks.login).toHaveBeenCalledTimes(1);
});
it('keeps the same working login form when WebGL2 is unavailable', async () => {
  mocks.unsupported = true; mocks.login.mockResolvedValueOnce({ id: 'fixture-user' });
  await render();
  expect(host.querySelector('canvas').classList.contains('glass-hidden')).toBe(true);
  expect(host.textContent).toContain('Study Birds CRM');
  await type('email', 'employee@example.test'); await type('password', 'Fixture!Password2027');
  await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(mocks.login).toHaveBeenCalledWith('employee@example.test', 'Fixture!Password2027');
});
it('disables submission while CRM authentication is pending', async () => {
  mocks.loading = true;
  await render();
  expect(host.querySelector('button[type="submit"]').disabled).toBe(true);
  expect(host.querySelector('form').getAttribute('aria-busy')).toBe('true');
});

it('indexes only the public login and restores noindex when leaving for the private app', async () => {
  await render();
  expect(document.title).toContain('Study Birds CRM');
  expect(document.head.querySelector('meta[name="robots"]').content).toBe('index, follow, max-image-preview:large');
  expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
  expect(document.head.querySelector('link[rel="canonical"]').href).toBe('https://www.studybirdscrm.com/login');
  expect(JSON.parse(document.getElementById('crm-login-schema').textContent)['@graph']).toHaveLength(3);
  await act(async () => root.render(null));
  expect(document.head.querySelector('meta[name="robots"]').content).toBe('noindex, follow');
  expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
  expect(document.getElementById('crm-login-schema')).toBeNull();
});

