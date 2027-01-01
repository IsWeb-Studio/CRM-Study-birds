# CRM search indexing

Canonical public page: `https://www.studybirdscrm.com/login`.
The login page is public; dashboard content still requires existing authentication.

`npm --prefix client run build` now builds the SPA and renders the real login
component into `client/dist/login/index.html`. It uses no credentials or customer
data. Vite's manifest maps images and login CSS to their production assets.
The page works with its existing React behavior after JavaScript loads. The
build-time renderer does not call authentication APIs.

Only the public login has `index, follow`, a canonical URL, title, description,
Open Graph/Twitter metadata and WebSite/WebPage/Organization JSON-LD. The default
SPA HTML has `noindex, follow`. Login metadata is also updated on client-side
navigation and its indexing permission is reset on unmount. This metadata is
not access control; the existing backend authentication remains responsible for
protecting records.

The build emits a real `robots.txt` and XML sitemap containing only `/login`.
Do not list authenticated CRM pages in the sitemap. Private frontend routes
remain crawlable so search engines can read their `noindex` directive. API and
upload paths are disallowed. Both Vercel configs explicitly serve the public
prerendered login before the SPA fallback.

The production HTML and component tests validate indexing rules, canonical URL,
structured data, static content, asset existence and the existing login behavior.

## Google Search Console

The owner supplied the HTML verification file. It is published at
`/googlef43a0dba5d5445f1.html` with its exact Google-provided contents.
Google's ownership confirmation and indexing request still require completion
in the owner's Search Console account.

1. Open https://search.google.com/search-console/ and add the URL-prefix property
   `https://www.studybirdscrm.com/` using the owner's Google account.
2. Confirm ownership with Google's HTML tag (add its exact public verification
   token to `client/index.html` and redeploy), or use DNS verification if preferred.
3. Submit `https://www.studybirdscrm.com/sitemap.xml` under Sitemaps.
4. Inspect `https://www.studybirdscrm.com/login`, run a live test, then request indexing.

Indexing and timing are Google's decisions; a sitemap or technical compliance
does not guarantee search inclusion.
