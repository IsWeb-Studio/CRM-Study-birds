import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { websiteSections } from '../websiteSections.js';
import WebsitePage from '../pages/WebsitePage.jsx';
import { Card, Button } from './UI.jsx';
import { UnifiedSectionContext } from './UnifiedSectionContext.jsx';
import {ReadCount,ModuleReadCount} from './SharedReadState.jsx';
import SourceRecordActions from './SourceRecordActions.jsx';
import { useAuth } from '../auth.jsx';
import { can } from '../permissions.js';
import CatalogNavigation from './CatalogNavigation.jsx';

const primary = { students:'students', admissions:'applications', finance:'financials', hr:'employees', programs:'programs', universities:'universities',scholarships:'scholarshipCatalog' };
const nativeLabels = { students:'الطلاب', admissions:'طلبات القبول', finance:'الفواتير', hr:'الموظفون', programs:'البرامج', universities:'البحث وعروض الأسعار', consultancy:'العملاء المحتملون', inbox:'المحادثات', reception:'الاستقبال', scholarships:'دليل المنح', settings:'إعدادات المؤسسة', catalogManagement:'تحرير الدليل' };
export default function SectionWorkspace({ module, children }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(() => params.get('resource') && params.get('resource') !== primary[module] ? params.get('resource') : children ? 'main' : websiteSections[module]?.[0]);
  const [records, setRecords] = useState({}), [connection, setConnection] = useState(null), [errors, setErrors] = useState([]), [loading, setLoading] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const requestVersion = ++version.current;
    setLoading(true);
    try {
      const status = await api('/api/integrations/website/status'); if (version.current !== requestVersion) return; setConnection(status);
      if (!status.ready) { setRecords({}); setLoading(false); return; }
      const mainKeys = module === 'universities' ? ['universities','programs'] : primary[module] ? [primary[module]] : [];
      const keys = tab === 'main' ? mainKeys.filter(key => status.resources.some(item => item.key === key)) : [];
      if (module === 'inbox' && tab === 'main') keys.push('messaging','mail');
      const results = await Promise.allSettled(keys.map(key => api(key === 'messaging' ? '/api/integrations/website/messaging/contacts' : key === 'mail' ? '/api/integrations/website/section-mail' : `/api/integrations/website/requests/${key}`)));
      const next = {}, failed = [];
      if (version.current !== requestVersion) return;
      results.forEach((result, i) => { if (result.status === 'fulfilled') next[keys[i]] = ['messaging','mail'].includes(keys[i]) ? { rows:result.value } : result.value; else failed.push(`${status.resources.find(item => item.key === keys[i])?.label || (keys[i] === 'mail' ? 'البريد' : 'المحادثات')}: ${result.reason.message}`); });
      Object.values(next).forEach(data => {failed.push(...(data.relatedErrors || []));if(data.stale)failed.push('تعذر تحديث الدليل؛ المعروض آخر بيانات الموقع المحفوظة.');});
      if (version.current !== requestVersion) return;
      // Load the native section after source identities have been materialized.
      const nativePaths = {students:'/api/students?page=1&limit=50', admissions:'/api/applications', finance:'/api/invoices', hr:'/api/hr'};
      if (nativePaths[module] && tab === 'main') {
        try {
          const [native,students,settings]=await Promise.all([api(nativePaths[module]),['admissions','finance'].includes(module)?api('/api/students'):null,module==='admissions'?api('/api/settings'):null]);
          const key = primary[module];
          next[key] = {...next[key], nativePayload:native, nativeRows:module === 'students' ? native.items || [] : module === 'hr' ? native.employees || [] : native};
          if(students)next[key].nativeStudents=students;
          if(settings)next[key].nativeSettings=settings;
        }
        catch (error) {failed.push(error.message);}
      }
      if (version.current !== requestVersion) return;
      setRecords(current => ({ ...current, ...next })); setErrors(failed);
    } catch (e) { if (version.current === requestVersion) setErrors([e.message]); } finally { if (version.current === requestVersion) setLoading(false); }
  }, [module, tab]);
  useEffect(() => { setRecords({}); setErrors([]); }, [module]);
  useEffect(() => { refresh(); return () => { version.current++; }; }, [refresh]);
  useEffect(() => { const resource = params.get('resource'); setTab(resource && websiteSections[module]?.includes(resource) ? resource === primary[module] ? 'main' : resource : children ? 'main' : websiteSections[module]?.[0]); }, [params, module]);
  const resources = (connection?.resources || []).filter(item => websiteSections[module]?.includes(item.key) && item.key !== primary[module] && !(module === 'universities' && item.key === 'programs'));
  const changeTab = nextTab => {
    const next = new URLSearchParams(params);
    next.delete('id');
    if (nextTab === 'main') next.delete('resource'); else next.set('resource', nextTab);
    setParams(next);
  };
  const notificationRecord = params.get('resource') === primary[module] && records[primary[module]]?.rows?.find(row => row._id === params.get('id'));
  const dismissNotification = () => { const next = new URLSearchParams(params); next.delete('id'); setParams(next, { replace:true }); };
  const localRows = [];
  return <UnifiedSectionContext.Provider value={{ records, refresh, ready:connection?.ready, writesEnabled:connection?.writesEnabled }}><div className="section-workspace">
    {['universities','programs','scholarships','catalogManagement'].includes(module) && <CatalogNavigation/>}
    <Card className="section-tools"><div className="panel-toolbar"><nav className="table-actions" aria-label="أقسام الصفحة">
      {children && <Button aria-current={tab === 'main' ? 'page' : undefined} variant={tab === 'main' ? 'primary' : 'ghost'} onClick={() => changeTab('main')}>{nativeLabels[module] || 'السجلات'} <ModuleReadCount module={module}/></Button>}
      {resources.map(item => <Button key={item.key} aria-current={tab === item.key ? 'page' : undefined} variant={tab === item.key ? 'primary' : 'ghost'} onClick={() => changeTab(item.key)}>{item.label.replace('الموقع','').trim()} <ReadCount resources={[item.key]}/></Button>)}
    </nav><div className="table-actions">{tab === 'main' && ['programs','catalogManagement'].includes(module) && connection?.writesEnabled && can(user, 'manageWebsite') && <SourceRecordActions label="إضافة برنامج" record={{websiteSource:{resource:'programs',record:{}}}} />}{tab === 'main' && module === 'catalogManagement' && connection?.writesEnabled && can(user,'manageWebsite') && <SourceRecordActions label="إضافة جامعة" record={{websiteSource:{resource:'universities',record:{}}}} />}{tab === 'main' && module === 'catalogManagement' && connection?.writesEnabled && can(user,'manageWebsite') && <SourceRecordActions label="إضافة دولة" record={{websiteSource:{resource:'countries',record:{}}}} />}{tab === 'main' && module === 'scholarships' && connection?.writesEnabled && can(user,'manageWebsite') && <SourceRecordActions label="إضافة منحة" record={{websiteSource:{resource:'scholarshipCatalog',record:{}}}} />}<Button variant="secondary" disabled={loading} onClick={refresh}>تحديث</Button></div></div></Card>
    {errors.map(error => <p key={error} role="alert" className="website-error">{error}</p>)}
    {connection && !connection.ready && <p role="status">ربط الموقع غير مفعّل؛ السجلات الحالية متاحة.</p>}
    {tab === 'main' && (module === 'catalogManagement' ? <WebsitePage embedded resources={['countries','universities','programs','scholarshipCatalog','studyFields']} /> : children)}
    {tab !== 'main' && <WebsitePage key={tab} embedded resources={[tab]} localRows={localRows} />}
    {notificationRecord && <WebsitePage dialogOnly resources={[primary[module]]} externalRecord={notificationRecord} onDismiss={dismissNotification} onSaved={() => { dismissNotification(); refresh(); }} />}
  </div></UnifiedSectionContext.Provider>;
}
