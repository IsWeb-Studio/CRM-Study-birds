const fail = (message, status) => Object.assign(new Error(message), { status });
export function mountStudentTeam(app, { client, allowModule, readDb }) {
  const managers = (req, res, next) => ['admin', 'management'].includes(req.user.role) ? next() : res.status(403).json({ message: 'إدارة فريق الطالب متاحة للإدارة فقط.' });
  async function linkedStudent(req) {
    const db = await readDb();
    const student = db.students.find(row => row.id === req.params.id && row.companyId === req.user.companyId);
    if (!student) throw fail('الطالب غير موجود.', 404);
    if (!/^[a-f\d]{24}$/i.test(student.websiteSource?.id || '')) throw fail('اربط الطالب بحساب الموقع أولًا قبل تعيين فريقه.', 409);
    return student.websiteSource.id;
  }
  app.get('/api/students/:id/support-team', allowModule('students'), managers, async (req, res) => {
    const id = await linkedStudent(req);
    const team = await client.request(`/crm/students/${id}/support-team`);
    res.set('Cache-Control', 'no-store').json(team);
  });
  app.put('/api/students/:id/support-team', allowModule('students'), managers, async (req, res) => {
    if (process.env.STUDY_BIRDS_ALLOW_WRITES !== 'true') throw fail('الكتابة في الموقع معطلة. فعّل STUDY_BIRDS_ALLOW_WRITES على خادم CRM.', 403);
    const ids = req.body?.memberIds;
    if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) || new Set(ids).size !== ids.length || Object.keys(req.body).some(key => key !== 'memberIds')) throw fail('قائمة الفريق غير صالحة.', 400);
    const id = await linkedStudent(req);
    const saved = await client.request(`/crm/students/${id}/support-team`, { method: 'PUT', body: { memberIds: ids } });
    res.set('Cache-Control', 'no-store').json(saved);
  });
}
