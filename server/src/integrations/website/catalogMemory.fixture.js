// Isolated regression fixture, launched with a 256MiB V8 heap by the integration test.
import {MongoClient} from 'mongodb';
import {createWebsiteClient,mountWebsiteRoutes} from './website.service.js';
const uri=process.env.CATALOG_STORAGE_TEST_URI;
if(!/^mongodb:\/\/127\.0\.0\.1:/.test(uri || ''))throw new Error('Local test MongoDB is required');
process.env.MONGODB_URI=uri;process.env.MONGODB_DB_NAME='catalog_memory_isolated';process.env.CRM_ATOMIC_STORAGE_ENABLED='false';
let peak=0;const sample=()=>{peak=Math.max(peak,process.memoryUsage().heapUsed);};
const total=7586;
const row=index=>({_id:(index+1).toString(16).padStart(24,'0'),title:`تخصص ${index}`,summary:`تفاصيل البرنامج ${index} `.repeat(180),summaryEn:`Full detail ${index} `.repeat(150),tuition:5000+index,partnerTuition:4500+index,language:index%2?'English':'Turkish',degreeLevel:'Bachelor',__v:1,university:{_id:'university',name:'جامعة اختبار',country:{name:'تركيا',heroImage:'https://example.test/image'},city:'إسطنبول'}});
const mongo=await new MongoClient(uri).connect();
await mongo.db(process.env.MONGODB_DB_NAME).collection('app_state').insertOne({_id:'default',payload:{users:[],leads:[],students:[],applications:[],settings:{},educationCatalog:{universities:[{id:'legacy',name:'Keep'}],programs:[],scholarships:[]},websiteCatalogArchive:{universities:[{id:'history',notes:'أرشيف '.repeat(200000)}]},websiteCatalogSnapshots:{}}});
await mongo.close();
const appDb=await import('../../db.js');
const client=createWebsiteClient({config:()=>({enabled:true,ready:true,baseUrl:'https://fixture.example/api',token:'isolated-fixture'}),fetchImpl:async url=>{
 sample();const target=new URL(url);
 if(target.pathname==='/api/programs'){
  const page=Number(target.searchParams.get('page') || 1),start=(page-1)*100;
  return new Response(JSON.stringify({items:Array.from({length:Math.min(100,total-start)},(_,index)=>row(start+index)),pagination:{totalPages:Math.ceil(total/100)}}));
 }
 if(target.pathname.startsWith('/api/programs/'))return new Response(JSON.stringify(row(0)));
 return new Response(JSON.stringify([]));
}});
const routes=[];const router=Object.fromEntries(['get','post','put'].map(method=>[method,(...args)=>routes.push(args)]));
mountWebsiteRoutes(router,{allowAction:()=>()=>{},allowModule:()=>()=>{},readDb:appDb.readDb,mutateDb:appDb.mutateDb,client});
const gateway=routes.find(args=>args[0]==='/api/integrations/website/requests/:resource').at(-1);
for(let iteration=0;iteration<4;iteration++){
 let result,error;
 const [catalog]=await Promise.all([client.catalog(),gateway({params:{resource:'programs'},query:{},user:{role:'admin',companyId:'fixture'}},{json:value=>{result=value;}},value=>{error=value;})]);
 if(error)throw error;
 if(result.rows.length!==total || catalog.programs.length!==total || !result.readStateDeferred)throw new Error('Incomplete catalog');
 if(result.rows.some(item=>item.summary))throw new Error('Full descriptions retained in list');
 await appDb.mutateDb(draft=>{draft.websiteCatalogSnapshots.fixture={catalog};draft.settings.iteration=iteration;});
 sample();
}
if(!(await client.detail('programs','a'.repeat(24))).summary)throw new Error('Full detail missing');
if((await appDb.readDb()).websiteCatalogArchive.universities[0].id!=='history')throw new Error('Archive missing');
console.log(JSON.stringify({programs:total,iterations:4,peakHeapMiB:Math.round(peak/1024/1024),maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
process.exit(0);
