import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogListRow} from './catalogListRow.js';
import {createWebsiteClient, mountWebsiteRoutes} from './website.service.js';

test('catalog lists keep offer identity/prices/version, while full detail remains available', async () => {
  const full={_id:'a'.repeat(24),__v:9,title:'Medicine',currency:'EUR',tuition:5000,partnerTuition:4500,language:'English',degreeLevel:'Bachelor',summary:'Long description',requirements:{keep:true},university:{_id:'u1',name:'University',city:'City',description:'Long university description',country:{_id:'c1',name:'Country',heroImage:'Large media'}}};
  Object.assign(full,{mainCategoryKey:'health',mainCategoryName:'الطب والعلوم الصحية',fieldOfStudy:'الطب'});
  const list=catalogListRow('/programs',full);
  assert.equal(list.mainCategoryKey,'health');assert.equal(list.fieldOfStudy,'الطب');
  assert.equal(list.summary,undefined);assert.equal(list.university.country.heroImage,undefined);
  for(const key of ['_id','__v','title','currency','tuition','partnerTuition','language','degreeLevel'])assert.equal(list[key],full[key]);
  assert.equal(list.university.country.name,'Country');assert.equal(full.summary,'Long description');
  const client=createWebsiteClient({config:()=>({enabled:true,ready:true,baseUrl:'https://fixture.example/api',token:'fixture'}),fetchImpl:async url=>new Response(JSON.stringify(new URL(url).pathname.endsWith(full._id)?full:{items:[full],pagination:{totalPages:1}}),{status:200})});
  assert.equal((await client.resource('programs')).rows[0].summary,undefined);
  assert.equal((await client.detail('programs',full._id)).summary,'Long description');
});

test('metadata dialogs and catalog lists do not request read states for every offer',async()=>{
  const routes=[];const app=Object.fromEntries(['get','post','put'].map(method=>[method,(...args)=>routes.push(args)]));
  let reads=0,writes=0,remote=0;
  mountWebsiteRoutes(app,{allowAction:()=>()=>{},allowModule:()=>()=>{},readDb:async()=>({}),mutateDb:async fn=>{writes++;return fn({});},client:{resource:async()=>{remote++;return {rows:[{_id:'a'.repeat(24),title:'Medicine'}]};},request:async()=>{reads++;throw new Error('Unexpected full state fetch');}}});
  const handler=routes.find(row=>row[0]==='/api/integrations/website/requests/:resource').at(-1);
  const req={params:{resource:'programs'},query:{metadata:'1'},user:{role:'admin',companyId:'fixture'}};
  let result,error;const response={json:data=>{result=data;}};
  await handler(req,response,value=>{error=value;});
  assert.equal(error,undefined);assert.equal(remote,0);assert.equal(writes,0);assert.equal(result.detailSupported,true);assert.equal(result.capabilities.edit,true);
  await handler({...req,query:{}},response,value=>{error=value;});
  assert.equal(error,undefined);assert.equal(result.rows.length,1);assert.equal(result.readStateDeferred,true);assert.equal(reads,0);
});
