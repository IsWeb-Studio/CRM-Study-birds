const pick = (row, fields) => Object.fromEntries(fields.filter(key => row[key] !== undefined).map(key => [key, row[key]]));
const identifiers = ['_id', '__v', 'createdAt', 'updatedAt'];
function university(row) {
  if (!row || typeof row !== 'object') return row;
  const result = pick(row, [...identifiers, 'name', 'nameEn', 'slug', 'city', 'language', 'ranking', 'logo', 'tuitionRange', 'featured', 'isPartnerInstitution']);
  result.country = row.country && typeof row.country === 'object' ? pick(row.country, ['_id', 'name', 'nameAr', 'ar', 'en', 'code', 'slug']) : row.country;
  return result;
}
// Lists power search/selection. Full descriptions and media are fetched from
// the existing detail endpoint when a record is opened, never discarded there.
export function catalogListRow(path, row) {
  if (path === '/universities') return university(row);
  if (path !== '/programs') return row;
  const result = pick(row, [...identifiers, 'title', 'titleEn', 'slug', 'degreeLevel', 'fieldOfStudy', 'fieldsOfStudy', 'mainCategoryKey', 'mainCategoryName', 'language', 'duration', 'tuition', 'partnerTuition', 'currency', 'availability', 'applicationDeadline', 'intake', 'popularity', 'featured']);
  result.university = university(row.university);
  return result;
}
