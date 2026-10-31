import test from 'node:test';
import assert from 'node:assert/strict';
import {createWebsiteClient,websiteResources} from './website.service.js';
import {websiteSections} from './website.sections.js';
const id='a'.repeat(24);
const response=data=>({ok:true,status:200,json:async()=>data});
test('referral rewards share website policies, require revisions and belong to finance',async()=>{
  assert(websiteSections.finance.includes('referralPolicies'));
  assert.equal(websiteResources.referralPolicies.path,'/admin/student-financials/referral-policies');
  const writes=[];
  const client=createWebsiteClient({config:()=>({enabled:true,ready:true,baseUrl:'https://website.example/api',token:'test'}),fetchImpl:async(url,options)=>{
    if(options.method==='GET')return response([{_id:id,__v:3,scope:'default',amount:15,enabled:true}]);
    writes.push({url,body:JSON.parse(options.body)});return response({});
  }});
  await client.editResource('referralPolicies',id,{amount:27.5,enabled:true,expectedVersion:3});
  assert.equal(writes[0].url,`https://website.example/api/admin/student-financials/referral-policies/${id}`);
  assert.equal(writes[0].body.amount,27.5);assert.equal(writes[0].body.expectedVersion,3);
  await assert.rejects(client.editResource('referralPolicies',id,{amount:2,enabled:true,expectedVersion:2}),{status:409});
  await assert.rejects(client.editResource('referralPolicies',id,{amount:2,enabled:true}),{status:428});
  await client.editResource('referralPolicies',undefined,{studentId:'b'.repeat(24),amount:10,enabled:true});
  assert.equal(writes[1].body.studentId,'b'.repeat(24));
});
