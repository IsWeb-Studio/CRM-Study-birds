import { useEffect } from 'react';
import { SITE_NAME, LOGIN_TITLE, LOGIN_URL, loginMeta, loginStructuredData } from './site.js';

// Static /login HTML has the same metadata. Also handle SPA entry from a private
// route, and restore noindex when this page leaves after authentication.
export default function LoginSeo() {
  useEffect(() => {
    document.title = LOGIN_TITLE;
    for (const [attribute, key, value] of loginMeta) {
      let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, key);
        document.head.append(element);
      }
      element.setAttribute('content', value);
    }
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical); }
    canonical.href = LOGIN_URL;
    let schema = document.getElementById('crm-login-schema');
    if (!schema) { schema = document.createElement('script'); schema.id = 'crm-login-schema'; schema.type = 'application/ld+json'; document.head.append(schema); }
    schema.textContent = JSON.stringify(loginStructuredData);
    return () => {
      document.title = SITE_NAME;
      document.head.querySelector('meta[name="robots"]')?.setAttribute('content', 'noindex, follow');
      document.head.querySelector('link[rel="canonical"]')?.remove();
      document.getElementById('crm-login-schema')?.remove();
    };
  }, []);
  return null;
}
