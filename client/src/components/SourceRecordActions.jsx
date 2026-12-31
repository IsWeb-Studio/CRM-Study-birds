import React, { useContext, useState } from 'react';
import {RecordUnread} from './SharedReadState.jsx';
import WebsitePage from '../pages/WebsitePage.jsx';
import { Button } from './UI.jsx';
import { UnifiedSectionContext } from './UnifiedSectionContext.jsx';
export default function SourceRecordActions({ record, onSaved, label }) {
  const [open, setOpen] = useState(false);
  const { refresh } = useContext(UnifiedSectionContext);
  const source = record?.websiteSource;
  if (!source) return null;
  const actionLabel = label || ({universities:'تفاصيل الجامعة',programs:'تفاصيل البرنامج',scholarshipCatalog:'تفاصيل المنحة',students:'حساب الطالب',applications:'تفاصيل الطلب',financials:'تفاصيل الفاتورة',employees:'تفاصيل الموظف'}[source.resource]) || 'عرض التفاصيل';
  return <><Button variant="secondary" type="button" onClick={() => setOpen(true)}>{actionLabel} <RecordUnread record={record}/></Button>
    {open && <WebsitePage dialogOnly resources={[source.resource]} externalRecord={source.record || { _id:source.id }} onDismiss={() => setOpen(false)} onSaved={() => { setOpen(false); refresh(); onSaved?.(); }} />}
  </>;
}
