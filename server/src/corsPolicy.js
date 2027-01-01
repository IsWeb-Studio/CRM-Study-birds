// CLIENT_ORIGINS accepts a list; CLIENT_ORIGIN is the legacy single-origin fallback.
// An unset value retains the existing local-development behavior.
export function corsOriginPolicy(configured = '') {
  const allowed = new Set(String(configured).split(',').map(value => value.trim().replace(/\/+$/, '')).filter(Boolean));
  if (!allowed.size) return true;
  return (origin, callback) => callback(null, !origin || allowed.has(origin));
}
