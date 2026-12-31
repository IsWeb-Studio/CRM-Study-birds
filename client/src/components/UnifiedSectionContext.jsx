import React, { createContext, useContext, useMemo } from 'react';
import { normalizeWebsiteRecord, mergeRecords, mergeCatalogRecords } from '../unifiedRecords.js';
export const UnifiedSectionContext = createContext({ records: {}, refresh: () => {}, ready: false });
export function useUnifiedRecords(local, resource) {
  const { records } = useContext(UnifiedSectionContext);
  return useMemo(() => mergeRecords(local, (records[resource]?.rows || []).map(row => normalizeWebsiteRecord(resource, row)), resource, records[resource]?.nativeRows || []), [local, records, resource]);
}
export function useUnifiedCatalog(local) {
  const {records} = useContext(UnifiedSectionContext);
  return useMemo(() => {
    const merge = (rows, key) => mergeCatalogRecords(rows || [], (records[key]?.rows || []).map(row => normalizeWebsiteRecord(key, row)), key);
    const universities = merge(local.universities, 'universities');
    const programs = merge(local.programs, 'programs');
    const scholarships = merge(local.scholarships, 'scholarshipCatalog');
    const countries = merge((local.countries || []).map(row => typeof row === 'string' ? {id:`crm-country:${row}`,name:row} : row), 'countries');
    return {...local, universities, programs, scholarships, countries, summary:{...local.summary,universities:universities.length,programs:programs.length,scholarships:scholarships.length,countries:countries.length}};
  }, [local, records]);
}
