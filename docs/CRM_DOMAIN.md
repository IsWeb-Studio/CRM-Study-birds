# CRM domain and backend

The verified Vercel domain `studybirdscrm.com` redirects to its existing primary
`www.studybirdscrm.com`. Both forms open the CRM. Canonical SEO URLs and the
sitemap use the primary `https://www.studybirdscrm.com/login` to match this setup.

Production and preview set `VITE_API_URL` to an empty string. The client uses
same-origin `/api` and `/uploads` paths, which Vercel proxies to the existing
Render API `https://crm-study-birds.onrender.com`. Rewrites precede the SPA
fallback in both Vercel configs. API responses have `private, no-store` caching.
Local development keeps Vite's localhost:4000 proxy. No new Render service or
custom domain is required, and the existing backend URL stays available.

Render's Dashboard/MCP configuration is the source of truth for these values.
`CLIENT_ORIGIN` is the primary `https://www.studybirdscrm.com`, also used for Meta
OAuth's return to the CRM. `CLIENT_ORIGINS` is the comma-separated CORS allowlist:

- `https://studybirdscrm.com`
- `https://www.studybirdscrm.com`
- `https://crm-study-birds-rho.vercel.app`

`corsOriginPolicy` accepts that list while retaining single-origin compatibility.
Changing CORS does not remove API authentication or permissions. Other Render
environment variables remain untouched. The Blueprint declares CLIENT_ORIGIN
with `sync: false`; the allowlist is service configuration and is not embedded
in source. Legacy setups using only CLIENT_ORIGIN remain compatible.

The user-provided Google verification file is served at
`/googlef43a0dba5d5445f1.html` with the exact required content. It remains in public
assets across future builds. Completing Google's Verify action and submitting
the sitemap must still happen in the owner's Search Console account.
