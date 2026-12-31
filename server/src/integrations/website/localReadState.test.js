import test from 'node:test';
import assert from 'node:assert/strict';
import {localStates,localSummary,markLocalRead,canReadLocal,localDetail,localRevision,markLocalMany,markAllLocalRead} from './localReadState.js';
import {createHash} from 'node:crypto';
const admin={sub:'one',companyId:'company',role:'admin'};
const coworker={...admin,sub:'two'};
const database=()=>({students:[{id:'student',companyId:'company',name:'Student',status:'active'},{id:'foreign',companyId:'other',name:'Private'}],tasks:[],conversations:[]});
test('reading is shared across employees, updates reappear and business state is unchanged',()=>{
 const db=database(),state=localStates(db,admin,'crm:students',['student']).student;
 assert.equal(state.unread,true);markLocalRead(db,admin,'crm:students','student',state.version);
 assert.equal(localStates(db,coworker,'crm:students',['student']).student.unread,false);assert.equal(db.students[0].status,'active');
 db.students[0].name='Updated';assert.equal(localStates(db,coworker,'crm:students',['student']).student.unread,true);
 assert.throws(()=>markLocalRead(db,admin,'crm:students','student',state.version),{status:409});
});
test('company isolation and resource whitelists apply to reads and counters',()=>{
 const db=database();assert.equal(localSummary(db,admin)['crm:students'].total,1);
 assert.equal(localStates(db,admin,'crm:students',['foreign']).foreign,undefined);
 assert.throws(()=>markLocalRead(db,admin,'crm:students','foreign','version'),{status:404});assert.equal(canReadLocal(admin,'crm:__proto__'),false);
});
test('linked website projections never add a second unread copy',()=>{
 const db=database();db.students.push({id:'linked',companyId:'company',websiteSource:{resource:'students',id:'a'.repeat(24)}});
 assert.equal(localSummary(db,admin)['crm:students'].total,1);
});
test('conversation reading clears only the read indicator and never resolves the conversation',()=>{
 const db=database();db.conversations=[{id:'thread',companyId:'company',status:'pending',unreadCount:2}];
 const state=localStates(db,admin,'crm:conversations',['thread']).thread;markLocalRead(db,admin,'crm:conversations','thread',state.version);
 assert.equal(db.conversations[0].status,'pending');assert.equal(db.conversations[0].unreadCount,0);assert.equal(localStates(db,coworker,'crm:conversations',['thread']).thread.unread,false);
});

test('generic detail projection excludes payroll and credentials even for a user allowed to see the module',()=>{
 const db=database();db.employees=[{id:'employee',companyId:'company',name:'Employee',salary:5000,password:'Never expose',portalPassword:'Never expose'}];
 const detail=localDetail(db,admin,'crm:employees','employee');assert.equal(detail.record.name,'Employee');assert.equal(detail.record.salary,undefined);assert.equal(detail.record.password,undefined);assert.equal(detail.record.portalPassword,undefined);
});

test('read bookkeeping does not reopen records, but real content updates do',()=>{
 const db=database();db.students[0].updatedAt='2026-12-01T00:00:00Z';
 const state=localStates(db,admin,'crm:students',['student']).student;
 markLocalRead(db,admin,'crm:students','student',state.version);
 db.students[0].updatedAt='2026-12-31T00:00:00Z';
 assert.equal(localSummary(db,admin)['crm:students'].unread,0);
 db.students[0].notes='New information';
 assert.equal(localSummary(db,admin)['crm:students'].unread,1);
});

test('existing receipts from the prior revision format remain read',()=>{
 const db=database(),row=db.students[0];row.updatedAt='2026-12-01T00:00:00Z';
 const revision=createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a],[b])=>a.localeCompare(b))))).digest('hex');
 db.sharedReadReceipts={[JSON.stringify(['company','crm:students','student'])]:{revision,readAt:'2026-12-02T00:00:00Z'}};
 assert.equal(localStates(db,admin,'crm:students',['student']).student.unread,false);
});

test('selected reads preserve newer updates, reject other companies and keep request status',()=>{
 const db=database();db.students.push({id:'changed',companyId:'company',name:'Before',status:'pending'});
 const current=localStates(db,admin,'crm:students',['student','changed']);db.students[2].name='After';
 const result=markLocalMany(db,admin,'crm:students',[{id:'student',version:current.student.version},{id:'changed',version:current.changed.version},{id:'foreign',version:current.student.version}]);
 assert.deepEqual(result.conflicts,['changed','foreign']);
 assert.equal(result.states.student.unread,false);
 assert.equal(result.resources['crm:students'].unread,1);
 assert.equal(db.students[2].status,'pending');assert.equal(db.students[1].companyId,'other');
});

test('mark all covers more than a visible page and never marks linked or foreign records',()=>{
 const db={students:Array.from({length:115},(_,i)=>({id:String(i),companyId:'company',status:'pending'}))};
 db.students.push({id:'foreign',companyId:'other'},{id:'source',companyId:'company',websiteSource:{id:'remote'}});
 assert.equal(markAllLocalRead(db,admin,'crm:students').marked,115);
 assert.equal(localSummary(db,admin)['crm:students'].unread,0);
 assert.equal(Object.keys(db.sharedReadReceipts).length,115);
 assert.equal(db.students.length,117);assert.equal(db.students[0].status,'pending');
});

test('conversation counters follow incoming unread messages and ignore a bulk-read timestamp',()=>{
 const db={conversations:[{id:'thread',companyId:'company',status:'pending',unreadCount:1,updatedAt:'old'}]};
 markLocalRead(db,admin,'crm:conversations','thread',localRevision(db.conversations[0]));
 db.conversations[0].updatedAt='new';assert.equal(localSummary(db,admin)['crm:conversations'].unread,0);
 db.conversations[0].unreadCount=1;assert.equal(localSummary(db,admin)['crm:conversations'].unread,1);
 assert.equal(db.conversations[0].status,'pending');
});
