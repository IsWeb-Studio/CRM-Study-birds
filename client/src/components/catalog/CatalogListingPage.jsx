import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../../api.js';
import { Button, Card, Spinner, Toast } from '../UI.jsx';
import { useUnifiedCatalog } from '../UnifiedSectionContext.jsx';
import SourceRecordActions from '../SourceRecordActions.jsx';
import {Link} from 'react-router-dom';
import {useAuth} from '../../auth.jsx';
import {canOpenModule} from '../../permissions.js';

function matchesQuery(query, values) {
  if (!query) return true;
  const lowered = query.toLowerCase();
  return values.some(value => String(value || '').toLowerCase().includes(lowered));
}

function uniqueOptions(values) {
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
}

function CatalogSearch({ value, onChange, placeholder }) {
  return (
    <label className="catalog-search">
      <Search size={16} />
      <input value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="catalog-filter-select" value={value} onChange={event => onChange(event.target.value)}>
        <option value="">الكل</option>
        {options.map(option => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function CatalogTable({ columns, rows, emptyText }) {
  return (
    <div className="catalog-table-wrap">
      <table className="catalog-table">
        <thead>
          <tr>
            {columns.map(column => <th key={column.key}>{column.label}</th>)}<th>الإجراءات</th>
          </tr>
        </thead>
        <tbody>
          {rows.length ? rows.map((row, index) => (
            <tr key={row.id ?? row.offer_id ?? `${columns[0]?.key || 'row'}-${index}`}>
              {columns.map(column => (
                <td key={column.key}>
                  {column.render ? column.render(row) : row[column.key]}
                </td>
              ))}
              <td><SourceRecordActions record={row} /></td>
            </tr>
          )) : (
            <tr>
              <td colSpan={columns.length + 1} className="catalog-table-empty">{emptyText}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function CatalogListingPage({
  loadingText,
  cards,
  rowsSelector,
  columns,
  searchPlaceholder,
  emptyText,
  filterDefinitions,
  getSearchValues
}) {
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [localCatalog, setCatalog] = useState({ summary: {}, universities: [], programs: [], scholarships: [] });
  const catalog = useUnifiedCatalog(localCatalog);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const {user} = useAuth();
  useEffect(() => setPage(1), [filters, searchQuery]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const nextCatalog = await api('/api/education-catalog?source=crm');
        if (!active) return;
        setCatalog(nextCatalog);
      } catch (error) {
        if (active) setToast({ type: 'error', message: error.message });
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => rowsSelector(catalog), [catalog, rowsSelector]);

  const preparedFilters = useMemo(
    () => filterDefinitions.map(definition => ({
      ...definition,
      options: uniqueOptions(definition.getOptions ? definition.getOptions(catalog, rows) : rows.filter(row=>(definition.dependsOn || []).every(key=>!filters[key] || String(filterDefinitions.find(item=>item.key === key)?.getValue(row) || '').trim() === filters[key])).map(row => definition.getValue(row)))
    })),
    [catalog, filterDefinitions, rows, filters]
  );

  const filteredRows = useMemo(
    () => rows.filter(row => (
      preparedFilters.every(definition => {
        const selected = filters[definition.key];
        if (!selected) return true;
        return String(definition.getValue(row) || '').trim() === selected;
      }) && matchesQuery(searchQuery, getSearchValues(row))
    )),
    [filters, getSearchValues, preparedFilters, rows, searchQuery]
  );

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / 50));
  const currentPage = Math.min(page, pageCount);
  if (loading) return <div className="loading-page"><Spinner />{loadingText}</div>;

  return (
    <>
      <Card className="catalog-workbench">
        <div className="section-head">
          <div>
            <p className="eyebrow">الدليل الدراسي</p>
            <h2>البحث في الدليل</h2>
            <span>استخدم البحث النصي والفلاتر للوصول السريع إلى النتائج المطلوبة داخل هذا القسم.</span>
          </div>
        </div>

        <div className="catalog-summary-strip">{cards(catalog).map(({key,label,value}) => <span key={key}><strong>{value}</strong> {label}</span>)}</div>
        <div className="catalog-toolbar">
          <CatalogSearch value={searchQuery} onChange={setSearchQuery} placeholder={searchPlaceholder} />
          <div className="table-actions"><span className="catalog-results-count">النتائج المطابقة: {filteredRows.length}</span><Button type="button" variant="secondary" onClick={() => {setSearchQuery('');setFilters({});}}>مسح الفلاتر</Button>{canOpenModule(user,'universities') && <Link className="btn btn-primary" to="/universities">مقارنة الأسعار وتجهيز PDF</Link>}</div>
        </div>

        <div className="catalog-filters-grid">
          {preparedFilters.map(definition => (
            <FilterSelect
              key={definition.key}
              label={definition.label}
              value={filters[definition.key] || ''}
              options={definition.options}
              onChange={value => setFilters(current => ({ ...current, [definition.key]: value, ...Object.fromEntries(filterDefinitions.filter(item=>item.dependsOn?.includes(definition.key)).map(item=>[item.key,''])) }))}
            />
          ))}
        </div>
      </Card>

      <Card className="settings-card field-full">
        <div className="section-head">
          <div>
            <p className="eyebrow">نتائج الدليل الموحد</p>
            <h2>{'النتائج'}</h2>
            <span>يعرض هذا الجدول البيانات بعد تطبيق التصفية والبحث.</span>
          </div>
        </div>

        <CatalogTable columns={columns} rows={filteredRows.slice((currentPage - 1) * 50, currentPage * 50)} emptyText={emptyText} />
      </Card>

      <div className="catalog-pagination" aria-label="صفحات النتائج"><Button type="button" variant="secondary" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>السابق</Button><span>صفحة {currentPage} من {pageCount}</span><Button type="button" variant="secondary" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>التالي</Button></div>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
