import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
export default function StudentSupportTeam({ student, canManage, writesEnabled }) {
  const [team, setTeam] = useState(null);
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setTeam(null); setSelected([]); setError(''); setSaved(false);
    if (canManage && student.websiteSource?.id) {
      api(`/api/students/${encodeURIComponent(student.id)}/support-team`).then(data => {
        if (active) { setTeam(data); setSelected(data.members.map(member => member._id)); }
      }).catch(issue => { if (active) setError(issue.message); });
    }
    return () => { active = false; };
  }, [student.id, student.websiteSource?.id, canManage]);
  if (!canManage) return null;
  async function save() {
    if (busy) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const result = await api(`/api/students/${encodeURIComponent(student.id)}/support-team`, { method: 'PUT', body: JSON.stringify({ memberIds: selected }) });
      setSelected(result.members.map(member => member._id)); setSaved(true);
    } catch (issue) { setError(issue.message); }
    finally { setBusy(false); }
  }
  return <section className="card" aria-label="فريق الطالب">
    <h3>الموظفون المسؤولون عن الطالب</h3>
    <p>هذا الفريق يظهر للطالب في التطبيق والموقع. إسناد مستشار للطلب أو تغيير قسم الموظف لا يعيّن فريق الدعم تلقائيًا.</p>
    {!student.websiteSource?.id ? <p>اربط الطالب بحساب الموقع أولًا.</p> : <>
      {error && <p role="alert">{error}</p>}
      {!team && !error && <p>جاري تحميل الفريق...</p>}
      {team?.candidates?.map(member => <label key={member._id} style={{ display: 'block', padding: 8 }}>
        <input type="checkbox" disabled={busy || !writesEnabled || !team.canEdit} checked={selected.includes(member._id)} onChange={event => { setSaved(false); setSelected(ids => event.target.checked ? [...ids, member._id] : ids.filter(id => id !== member._id)); }} /> {member.name}
      </label>)}
      {team?.canEdit && !team.candidates.length && <p>لا يوجد موظفون نشطون بصلاحية الدعم.</p>}
      {team && !team.canEdit && <p>{team.members.map(member => member.name).join('، ') || 'لم يتم تعيين فريق.'} — يتطلب التعديل حساب إدارة الموقع.</p>}
      {team?.canEdit && <button type="button" disabled={busy || !writesEnabled} onClick={save}>{busy ? 'جاري الحفظ...' : 'حفظ فريق الطالب'}</button>}
      {!writesEnabled && <p>الكتابة إلى الموقع معطلة في إعدادات الربط.</p>}
      {saved && <p role="status">تم حفظ فريق الطالب في الموقع والتطبيق.</p>}
    </>}
  </section>;
}
