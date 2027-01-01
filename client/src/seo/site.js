export const SITE_NAME = 'Study Birds CRM';
export const SITE_ORIGIN = 'https://www.studybirdscrm.com';
export const LOGIN_URL = `${SITE_ORIGIN}/login`;
export const LOGIN_TITLE = `${SITE_NAME} | تسجيل الدخول وإدارة الطلاب`;
export const LOGIN_DESCRIPTION = 'سجّل الدخول إلى Study Birds CRM، نظام ستادي بيردز لإدارة الطلاب والاستشارات والقبول الجامعي ومتابعة طلبات الدراسة بالخارج في مساحة عمل واحدة.';
export const SHARE_IMAGE = `${SITE_ORIGIN}/brand/logo.png`;

export const loginStructuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': 'https://studybirds.net/#organization', name: 'Study Birds', url: 'https://studybirds.net/', logo: SHARE_IMAGE },
    { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#website`, name: SITE_NAME, alternateName: 'ستادي بيردز CRM', url: SITE_ORIGIN, inLanguage: 'ar', publisher: { '@id': 'https://studybirds.net/#organization' } },
    { '@type': 'WebPage', '@id': LOGIN_URL, url: LOGIN_URL, name: LOGIN_TITLE, description: LOGIN_DESCRIPTION, inLanguage: 'ar', isPartOf: { '@id': `${SITE_ORIGIN}/#website` } },
  ],
};

export const loginMeta = [
  ['name', 'description', LOGIN_DESCRIPTION],
  ['name', 'robots', 'index, follow, max-image-preview:large'],
  ['property', 'og:type', 'website'],
  ['property', 'og:site_name', SITE_NAME],
  ['property', 'og:title', LOGIN_TITLE],
  ['property', 'og:description', LOGIN_DESCRIPTION],
  ['property', 'og:url', LOGIN_URL],
  ['property', 'og:locale', 'ar_AR'],
  ['property', 'og:image', SHARE_IMAGE],
  ['property', 'og:image:alt', 'Study Birds'],
  ['name', 'twitter:card', 'summary'],
  ['name', 'twitter:title', LOGIN_TITLE],
  ['name', 'twitter:description', LOGIN_DESCRIPTION],
  ['name', 'twitter:image', SHARE_IMAGE],
];
