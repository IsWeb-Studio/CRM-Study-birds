import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { LOGIN_TITLE, LOGIN_URL, SITE_ORIGIN, loginMeta, loginStructuredData } from '../src/seo/site.js';

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const template = await readFile(resolve(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(resolve(dist, '.vite/manifest.json'), 'utf8'));
const vite = await createServer({ root, appType: 'custom', server: { middlewareMode: true, hmr: false }, logLevel: 'error' });
let content;
try { content = (await vite.ssrLoadModule('/src/seo/prerender.jsx')).renderLogin(); }
finally { await vite.close(); }

// SSR uses source asset URLs; replace them with the exact production manifest.
for (const [source, asset] of Object.entries(manifest)) {
  if (asset.file) content = content.replaceAll(`/${source}`, `/${asset.file}`);
}
if (content.includes('/src/assets/')) throw new Error('Unresolved source asset in public login HTML');
const css = (manifest['src/pages/Login.jsx']?.css || []).map(file => `<link rel="stylesheet" href="/${escape(file)}">`).join('\n');
const head = [
  ...loginMeta.map(([attribute, key, value]) => `<meta ${attribute}="${key}" content="${escape(value)}">`),
  `<link rel="canonical" href="${LOGIN_URL}">`,
  `<script id="crm-login-schema" type="application/ld+json">${JSON.stringify(loginStructuredData).replaceAll('<', '\\u003c')}</script>`,
  css,
].join('\n');
const html = template
  .replace(/<title>[^<]*<\/title>/, `<title>${escape(LOGIN_TITLE)}</title>`)
  .replace(/\s*<meta name="robots"[^>]*>/, '')
  .replace('</head>', `${head}\n</head>`)
  .replace('<div id="root"></div>', `<div id="root">${content}</div>`);
if (!html.includes('crm-login-email') || !html.includes('إدارة الطلاب')) throw new Error('Missing prerendered login content');
await mkdir(resolve(dist, 'login'), { recursive: true });
await writeFile(resolve(dist, 'login/index.html'), html);
await writeFile(resolve(dist, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /uploads/\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);
await writeFile(resolve(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${LOGIN_URL}</loc></url></urlset>\n`);
console.log('Prerendered public /login, robots.txt and sitemap.xml. Private SPA entry remains noindex.');
