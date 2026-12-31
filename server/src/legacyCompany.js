// Repair legacy single-company metadata without reassigning any business records.
export function restoreLegacyDefaultCompany(db, {id = 'company-default', name = 'Study Birds CRM', createdAt = new Date().toISOString()} = {}) {
  if (db.companies != null && !Array.isArray(db.companies)) throw new Error('Invalid company metadata');
  if (db.companies?.length) return false;
  const foreignRecord = Object.values(db).some(value => Array.isArray(value) && value.some(row => row?.companyId && row.companyId !== id));
  const foreignSettings = ['websiteSyncSettings', 'websiteSyncResults'].some(key => Object.keys(db[key] || {}).some(companyId => companyId !== id));
  if (foreignRecord || foreignSettings) return false;
  db.companies = [{id, name, slug: 'default-company', status: 'active', createdAt}];
  return true;
}
