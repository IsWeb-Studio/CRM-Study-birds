import test from 'node:test';
import assert from 'node:assert/strict';
import {saveStudentFollowup, mountStudentWorkspace, studentFollowupView} from './studentWorkspace.js';
const studentId='111111111111111111111111', advisorId='222222222222222222222222';
function fixture(){return {students:[{id:'student',companyId:'one',notes:'old',websiteSource:{id:studentId}}],employees:[{id:'employee',companyId:'one',status:'Active',websiteSource:{resource:'employees',id:advisorId}}],users:[]};}
test('followup view exposes explicit missing-link status without exposing credentials',()=>{
 const db=fixture();db.employees[0].department='Consultancy';db.employees[0].name='Advisor';
 assert.equal(studentFollowupView(db,req({})).consultants[0].websiteLinked,true);
 delete db.employees[0].websiteSource;db.employees[0].linkedUserId='local-user';db.users=[{id:'local-user',companyId:'one',passwordHash:'must-not-leak'}];
 const view=studentFollowupView(db,req({}));assert.equal(view.consultants[0].websiteLinked,false);assert.equal(JSON.stringify(view).includes('must-not-leak'),false);
 db.users[0].websiteAccountId=advisorId;assert.equal(studentFollowupView(db,req({})).consultants[0].websiteLinked,true);
});
const req = body => ({params:{id:'student'},user:{sub:'admin',companyId:'one',name:'Admin'},body});
test('actual save-followup route writes linked advisor before reporting local success, including retry and removal',async()=>{
 const db=fixture(),calls=[];
 const client={request:async(...args)=>{calls.push(args);assert.equal(db.students[0].notes,'old');return {};}};
 await saveStudentFollowup(db,req({consultantId:'employee',notes:'new'}),client,{STUDY_BIRDS_ALLOW_WRITES:'true'});
 assert.deepEqual(calls[0],[`/crm/students/${studentId}/advisor`,{method:'PUT',body:{advisorId}}]);
 assert.equal(db.students[0].consultantId,'employee');assert.equal(db.students[0].notes,'new');
 await saveStudentFollowup(db,req({consultantId:''}),{request:async(...args)=>calls.push(args)},{STUDY_BIRDS_ALLOW_WRITES:'true'});
 assert.equal(calls[1][1].body.advisorId,null);
 let handler;
 mountStudentWorkspace({get(){},post(){},patch(path,...handlers){assert.equal(path,'/api/students/:id/crm');handler=handlers.at(-1);}},{allowModule:()=>()=>{},allowAction:()=>()=>{},readDb:async()=>db,mutateDb:async fn=>fn(db),client:{request:async(...args)=>calls.push(args)}});
 const old=process.env.STUDY_BIRDS_ALLOW_WRITES;process.env.STUDY_BIRDS_ALLOW_WRITES='true';
 try{let result;await handler(req({consultantId:'employee'}),{json(value){result=value;}});assert.equal(result.consultantId,'employee');assert.equal(calls.length,3);}finally{if(old===undefined)delete process.env.STUDY_BIRDS_ALLOW_WRITES;else process.env.STUDY_BIRDS_ALLOW_WRITES=old;}
});
test('upstream denial, missing account link, foreign employee and disabled writes preserve CRM source',async()=>{
 for(const scenario of ['upstream','unlinked','foreign','disabled']){
  const db=fixture();if(scenario==='unlinked')delete db.employees[0].websiteSource;if(scenario==='foreign')db.employees[0].companyId='another';
  const before=structuredClone(db);let calls=0;
  await assert.rejects(saveStudentFollowup(db,req({consultantId:'employee',notes:'new'}),{request:async()=>{calls++;throw Object.assign(new Error('denied'),{status:403});}},{STUDY_BIRDS_ALLOW_WRITES:scenario==='disabled'?'false':'true'}));
  assert.deepEqual(db,before);assert.equal(calls,scenario==='upstream'?1:0);
 }
});
