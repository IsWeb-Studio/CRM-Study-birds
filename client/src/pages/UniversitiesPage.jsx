import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileDown, Search, RotateCcw } from 'lucide-react';
import { api, apiDownload, formatMoney } from '../api.js';
import { Badge, Button, Card, Field, Modal, Spinner, Toast } from '../components/UI.jsx';
import { useUnifiedCatalog } from '../components/UnifiedSectionContext.jsx';
import CatalogMultiFilter from '../components/CatalogMultiFilter.jsx';
import SourceRecordActions from '../components/SourceRecordActions.jsx';

const defaultFilters = {
  country: '',
  cities: [],
  availability: '',
  minPrice: '',
  maxPrice: '',
  university: '',
  degree: '',
  fieldOfStudy: '',
  major: '',
  languages: []
};

const defaultQuoteForm = {
  studentName: '',
  studentPhone: '',
  studentEmail: '',
  targetCountry: '',
  notes: ''
};

function unique(values) {
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
}

function parseAmount(raw) {
  const match = String(raw || '').replace(/,/g, '').match(/[\d.]+/);
  return match ? Number(match[0]) : 0;
}

function parseCurrency(raw, fallback = 'USD') {
  const value = String(raw || '');
  if (/^[A-Z]{3}$/.test(value)) return value;
  if (value.includes('EUR')) return 'EUR';
  if (value.includes('TRY')) return 'TRY';
  return fallback;
}

function normalizePrograms(catalog) {
  return (catalog.programs || []).map((item, index) => ({
    id: item.id || item.offer_id || `program-${index}`,
    university: item.university || 'جامعة غير محددة',
    country: item.country || '',
    city: item.city || '',
    degree: item.degree || '',
    major: item.title || item.major || item.department || item.program || '',
    fieldOfStudy: item.fieldOfStudy || '',
    language: item.language || '',
    availability: item.availability || 'Available',
    tuitionFee: parseAmount(item.fees),
    cashFee: parseAmount(item.discount_fees || item.fees),
    depositAmount: parseAmount(item.deposit_amount || item.deposit || item.advance_payment || item.depositFee),
    prepFee: parseAmount(item.prep_school_fee || item.prep_fee),
    currency: parseCurrency(item.currency || item.fees || item.discount_fees),
    campus: item.campus_name || '',
    raw: item
  }));
}

export default function UniversitiesPage() {
  const [localCatalog, setCatalog] = useState({ programs: [] });
  const catalog = useUnifiedCatalog(localCatalog);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [filters, setFilters] = useState(defaultFilters);
  const [quoteForm, setQuoteForm] = useState(defaultQuoteForm);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [page, setPage] = useState(1);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    api('/api/education-catalog?source=crm')
      .then(result => {
        if (active) {setCatalog(result);if(result.stale)setToast({type:'error',message:'تعذر تحديث الدليل؛ المعروض آخر بيانات موقع محفوظة.'});}
      })
      .catch(error => {
        if (active) setToast({ type: 'error', message: error.message });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => normalizePrograms(catalog), [catalog]);
  const countries = useMemo(
    () => unique([...(catalog.availableCountries || []), ...rows.map(row => row.country)]),
    [catalog.availableCountries, rows]
  );
  const availableCities = useMemo(
    () => unique(rows.filter(row => !filters.country || row.country === filters.country).map(row => row.city)),
    [filters.country, rows]
  );
  const universities = useMemo(
    () => unique([...(catalog.availableUniversities || []), ...rows.map(row => row.university)]),
    [catalog.availableUniversities, rows]
  );
  const hierarchyRows = useMemo(()=>rows.filter(row=>
    (!filters.country || row.country===filters.country) &&
    (!filters.university || row.university===filters.university) &&
    (!filters.degree || row.degree===filters.degree)
  ),[rows,filters.country,filters.university,filters.degree]);
  const specialties = useMemo(()=>unique(hierarchyRows.map(row=>row.fieldOfStudy)),[hierarchyRows]);
  const majors = useMemo(()=>unique(hierarchyRows.filter(row=>!filters.fieldOfStudy || row.fieldOfStudy===filters.fieldOfStudy).map(row=>row.major)),[hierarchyRows,filters.fieldOfStudy]);
  const updateFilter = (key,value)=>setFilters(current=>({
    ...current,[key]:value,
    ...(['country','university','degree','mainCategoryName'].includes(key)?{fieldOfStudy:'',major:''}:{}),
    ...(key==='fieldOfStudy'?{major:''}:{}),
    ...(key==='country'?{cities:[],university:''}:{}),
  }));
  const languages = useMemo(() => unique(rows.map(row => row.language)), [rows]);

  const filtered = useMemo(
    () =>
      rows.filter(row => {
        const matchesSearch = [row.university, row.fieldOfStudy, row.major, row.city, row.country, row.degree, row.language]
          .some(value => String(value || '').toLowerCase().includes(search.toLowerCase()));
        const matchesCountry = !filters.country || row.country === filters.country;
        const matchesCity = !filters.cities.length || filters.cities.includes(row.city);
        const matchesAvailability = !filters.availability || row.availability === filters.availability;
        const matchesUniversity = !filters.university || row.university === filters.university;
        const matchesDegree = !filters.degree || row.degree === filters.degree;
        const matchesSpecialty = !filters.fieldOfStudy || row.fieldOfStudy === filters.fieldOfStudy;
        const matchesMajor = !filters.major || row.major === filters.major;
        const matchesLanguages = !filters.languages.length || filters.languages.includes(row.language);
        const matchesMinPrice = !filters.minPrice || row.cashFee >= Number(filters.minPrice);
        const matchesMaxPrice = !filters.maxPrice || row.cashFee <= Number(filters.maxPrice);
        return matchesSearch && matchesCountry && matchesCity && matchesAvailability && matchesUniversity && matchesDegree && matchesSpecialty && matchesMajor && matchesLanguages && matchesMinPrice && matchesMaxPrice;
      }),
    [filters, rows, search]
  );

  const selected = useMemo(() => rows.filter(row => selectedIds.includes(row.id)), [rows, selectedIds]);
  const displayed = review ? selected : filtered;
  const pageCount = Math.max(1, Math.ceil(displayed.length / 24));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = displayed.slice((currentPage - 1) * 24, currentPage * 24);
  useEffect(() => setPage(1), [filters, search, review]);
  const toggleRow = id => setSelectedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const resetFilters = () => {setFilters(defaultFilters); setSearch(''); setReview(false);};

  const generateQuote = async () => {
    if (!selected.length) {
      setToast({ type: 'error', message: 'لا توجد نتائج حالية لإضافتها إلى ملف الـ PDF.' });
      return;
    }
    if (!quoteForm.studentName.trim()) {
      setToast({ type: 'error', message: 'اسم الطالب مطلوب قبل توليد ملف الـ PDF.' });
      return;
    }

    setGeneratingPdf(true);
    try {
      const blob = await apiDownload('/api/education-catalog/quote-pdf', {
        method: 'POST',
        body: JSON.stringify({
          student: {
            ...quoteForm,
            targetCountry: quoteForm.targetCountry || filters.country || selected[0]?.country || ''
          },
          items: selected
        })
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = quoteForm.studentName.trim().replace(/[^\p{L}\p{N}._ -]+/gu, '_');
      link.href = url;
      link.download = `university-quote-${safeName || 'student'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setQuoteOpen(false);
      setToast({ message: 'تم إنشاء ملف PDF وتنزيله بنجاح.' });
    } catch (error) {
      setToast({ type: 'error', message: error.message });
    } finally {
      setGeneratingPdf(false);
    }
  };

  if (loading) return <div className="loading-page"><Spinner />جارٍ تحميل دليل الجامعات...</div>;

  return (
    <>
      <Card className="catalog-workbench">
        <div className="catalog-workbench-head">
          <div><p className="eyebrow">دليل الجامعات وعروض الأسعار</p><h2>اختار المجال الدراسي، قارن البرامج، وجهّز عرض الطالب</h2>
            <p>قائمة واحدة للجامعات والبرامج. حدد العروض المناسبة لتضمينها في ملف الطالب.</p></div>
          <Button type="button" onClick={() => setQuoteOpen(true)} disabled={!selected.length}><FileDown size={18} /> تصدير عرض أسعار PDF ({selected.length})</Button>
        </div>
        <div className="catalog-summary-strip"><span><strong>{catalog.universities?.length || 0}</strong> جامعة</span><span><strong>{rows.length}</strong> برنامج</span><span><strong>{filtered.length}</strong> نتيجة مطابقة</span><span><strong>{selected.length}</strong> اختيار للملف</span></div>
        <label className="catalog-search"><Search size={18}/><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="ابحث بالتخصص أو الجامعة أو المدينة..." /></label>
        <div className="catalog-filters-grid">
          <Field label="الدولة">
            <select className="catalog-filter-select" value={filters.country} onChange={event => updateFilter('country',event.target.value)}>
              <option value="">الكل</option>
              {countries.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </Field>
          <Field label="الجامعة">
            <select className="catalog-filter-select" value={filters.university} onChange={event => updateFilter('university',event.target.value)}>
              <option value="">الكل</option>
              {universities.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </Field>
          <Field label="الدرجة">
            <input list="degree-options" value={filters.degree} onChange={event => updateFilter('degree',event.target.value)} />
            <datalist id="degree-options">
              {unique(rows.map(row => row.degree)).map(option => <option key={option} value={option} />)}
            </datalist>
          </Field>
          <CatalogMultiFilter label="المجال الدراسي" multiple={false} options={specialties} value={filters.fieldOfStudy?[filters.fieldOfStudy]:[]} onChange={values=>updateFilter('fieldOfStudy',values[0] || '')}/>
          <CatalogMultiFilter label="البرامج" multiple={false} options={majors} value={filters.major?[filters.major]:[]} onChange={values=>updateFilter('major',values[0] || '')}/>
        </div>
        <details className="catalog-advanced"><summary>فلاتر إضافية: السعر، اللغة، المدينة والإتاحة</summary><div className="catalog-filters-grid">
          <Field label="أقل سعر">
            <input type="number" value={filters.minPrice} onChange={event => setFilters({ ...filters, minPrice: event.target.value })} />
          </Field>
          <Field label="أعلى سعر">
            <input type="number" value={filters.maxPrice} onChange={event => setFilters({ ...filters, maxPrice: event.target.value })} />
          </Field>
          <Field label="حالة الإتاحة">
            <select className="catalog-filter-select" value={filters.availability} onChange={event => setFilters({ ...filters, availability: event.target.value })}>
              <option value="">الكل</option>
              <option value="Available">Available</option>
              <option value="Not Available">Not Available</option>
              <option value="Quota Full">Quota Full</option>
            </select>
          </Field>
          <CatalogMultiFilter label="المدن" options={availableCities} value={filters.cities} onChange={cities=>setFilters(current=>({...current,cities}))}/>
          <CatalogMultiFilter label="لغات الدراسة" options={languages} value={filters.languages} onChange={languages=>setFilters(current=>({...current,languages}))}/>
        </div></details>
        <div className="catalog-selection-bar"><div className="table-actions">
          <Button variant="secondary" type="button" disabled={!filtered.length} onClick={() => setSelectedIds(current => [...new Set([...current, ...filtered.map(row => row.id)])])}>تحديد النتائج المطابقة ({filtered.length})</Button>
          <Button variant={review ? 'primary' : 'secondary'} type="button" onClick={() => setReview(current => !current)}>{review ? 'الرجوع لكل النتائج' : `مراجعة الاختيارات (${selected.length})`}</Button>
          <Button variant="ghost" type="button" disabled={!selected.length} onClick={() => setSelectedIds([])}>مسح الاختيارات</Button>
        </div><Button variant="ghost" type="button" onClick={resetFilters}><RotateCcw size={16}/> مسح الفلاتر</Button></div>
      </Card>
      <div className="catalog-result-heading"><h2>{review ? 'اختيارات ملف الطالب' : 'النتائج المطابقة'} <Badge tone="purple">{displayed.length}</Badge></h2><span>الأسعار حسب كل برنامج وعملته</span></div>
      {!displayed.length && <Card><p role="status">{review ? 'لم تحدد عروضًا بعد. ارجع للنتائج واختر البرامج المناسبة.' : 'لا توجد نتائج مطابقة. جرّب تعديل الفلاتر.'}</p></Card>}
      <div className="catalog-grid university-results-grid">
        {visibleRows.map(row => (
          <Card className={`university-card ${selectedIds.includes(row.id) ? 'quote-selected' : ''}`} key={row.id}>
            <div className="university-card-head">
              <div>
                <strong>{row.university}</strong>
                <span>{row.city || '—'} / {row.country || '—'}</span>
              </div>
              <Badge tone={row.availability === 'Available' ? 'green' : row.availability === 'Quota Full' ? 'amber' : 'red'}>
                {({Available:'متاح','Not Available':'غير متاح','Quota Full':'اكتمل العدد'})[row.availability] || row.availability}
              </Badge>
            </div>

            <div className="university-card-meta">
              <span>المجال الدراسي: {row.fieldOfStudy || 'غير محدد'}</span>
              <span>البرنامج: {row.major || '—'}</span>
              <span>{row.language || '—'}</span>
              <span>{row.degree || '—'}</span>
              {row.campus ? <span>{row.campus}</span> : null}
            </div>

            <div className="price-grid">
              <div><small>رسوم الدراسة</small><strong>{formatMoney(row.tuitionFee, row.currency)}</strong></div>
              <div><small>رسوم الكاش</small><strong>{formatMoney(row.cashFee, row.currency)}</strong></div>
              <div><small>الدفعة الأولى</small><strong>{formatMoney(row.depositAmount, row.currency)}</strong></div>
              <div><small>السنة التحضيرية</small><strong>{formatMoney(row.prepFee, row.currency)}</strong></div>
            </div>

            <div className="catalog-actions">
              <SourceRecordActions record={row.raw} />
              <Button variant={selectedIds.includes(row.id) ? 'primary' : 'secondary'} aria-pressed={selectedIds.includes(row.id)} onClick={() => toggleRow(row.id)} type="button"><Check size={15} /> {selectedIds.includes(row.id) ? 'محدد للملف — إلغاء التحديد' : 'إضافة إلى عرض الطالب'}</Button>
            </div>
          </Card>
        ))}
      </div>

      <div className="catalog-pagination" aria-label="صفحات النتائج"><Button variant="secondary" type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>السابق</Button><span>صفحة {currentPage} من {pageCount}</span><Button variant="secondary" type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>التالي</Button></div>
      <Modal open={quoteOpen} onClose={() => !generatingPdf && setQuoteOpen(false)} title="تصدير عرض أسعار للطالب" subtitle={`سيشمل الملف ${selected.length} برنامجًا محددًا، بما فيها اختياراتك من فلاتر أخرى.`}>
        <div className="catalog-summary-strip" aria-label="تصنيف اختيارات ملف الطالب">
          <span><strong>{unique(selected.map(row=>row.fieldOfStudy)).length}</strong> مجال دراسي</span>
          <span><strong>{selected.length}</strong> عرض جامعي</span>
        </div>
        <p>يتضمن الملف المجال الدراسي والبرنامج لكل عرض، مع الجامعة والرسوم.</p>
        <div className="form-grid">
          <Field label="اسم الطالب"><input required value={quoteForm.studentName} onChange={event => setQuoteForm(current => ({...current, studentName: event.target.value}))} /></Field>
          <Field label="رقم الهاتف"><input value={quoteForm.studentPhone} onChange={event => setQuoteForm(current => ({...current, studentPhone: event.target.value}))} /></Field>
          <Field label="البريد الإلكتروني"><input type="email" value={quoteForm.studentEmail} onChange={event => setQuoteForm(current => ({...current, studentEmail: event.target.value}))} /></Field>
          <Field label="الدولة المستهدفة"><input value={quoteForm.targetCountry} onChange={event => setQuoteForm(current => ({...current, targetCountry: event.target.value}))} /></Field>
          <Field label="ملاحظات العرض" className="field-full"><textarea rows={3} value={quoteForm.notes} onChange={event => setQuoteForm(current => ({...current, notes: event.target.value}))}/></Field>
        </div>
        <div className="form-actions"><Button type="button" disabled={generatingPdf || !selected.length} onClick={generateQuote}><FileDown size={16}/>{generatingPdf ? 'جارٍ تجهيز الملف...' : 'تنزيل ملف PDF'}</Button><Button type="button" variant="secondary" disabled={generatingPdf} onClick={() => setQuoteOpen(false)}>رجوع للاختيارات</Button></div>
      </Modal>
      {selected.length > 0 && <><aside className="catalog-quote-dock" aria-label="عرض الطالب المحدد"><strong>{selected.length} برنامج في ملف الطالب</strong><div className="table-actions"><Button variant="secondary" type="button" onClick={() => setReview(true)}>مراجعة الملف</Button><Button type="button" onClick={() => setQuoteOpen(true)}><FileDown size={16}/> تجهيز PDF</Button></div></aside><div className="catalog-dock-space"/></>}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
