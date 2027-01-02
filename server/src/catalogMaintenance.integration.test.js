import test from 'node:test';
import assert from 'node:assert/strict';
import {MongoClient,ObjectId} from 'mongodb';
import {randomBytes} from 'node:crypto';
import {runCatalogMaintenance,restoreBackupToIsolatedDatabase,createVerifiedBackup} from './catalogMaintenance.js';
test('backup restores BSON, preserves people and website mirrors, and cleanup is idempotent',{skip:!process.env.CATALOG_BACKUP_TEST_URI},async()=>{
 const client=new MongoClient(process.env.CATALOG_BACKUP_TEST_URI);await client.connect();
 try{
  const db=client.db('crm_catalog_backup_test'),restore=client.db('restore_catalog_backup_test');
  const person={id:'student',name:'Preserved',createdAt:new Date(),attachmentId:new ObjectId()};
  const state={users:[person],employees:[person],students:[person],applications:[{id:'application',program:'Legacy title'}],invoices:[{id:'invoice',amount:5}],educationCatalog:{universities:[{id:'old-university'}],programs:[{id:'old-program'}],scholarships:[{id:'preserve-scholarship'}]},websiteCatalogArchive:{id:'archive',universities:[{id:'archived-u'}],programs:[{id:'archived-p'}]},websiteCatalogRows:{programs:[{id:'canonical-site-id'}]},websiteCatalogSnapshots:{company:{catalog:{programs:[{id:'canonical-site-id'}]}}}};
  const protectedRows=JSON.stringify({users:state.users,employees:state.employees,students:state.students,applications:state.applications,invoices:state.invoices,rows:state.websiteCatalogRows,snapshots:state.websiteCatalogSnapshots});
  await db.collection('app_state').insertOne({_id:'default',payload:state});await db.collection('education_catalog').insertOne({_id:'default',catalog:state.educationCatalog});
  const binary=randomBytes(6*1024*1024);await db.collection('large_documents').insertOne({_id:'large',binary});
  const args={db,readDb:async()=>state,mutateDb:async fn=>{const result=fn(state);await db.collection('app_state').updateOne({_id:'default'},{$set:{payload:state}});await db.collection('education_catalog').updateOne({_id:'default'},{$set:{catalog:state.educationCatalog}});return result;},runId:'catalog_backup_test_1'};
  await runCatalogMaintenance(args);
  assert.equal((await db.collection('catalog_maintenance_runs').findOne({_id:args.runId})).status,'complete');
  assert.equal(state.educationCatalog.programs.length,0);assert.equal(state.websiteCatalogArchive.programs.length,0);assert.equal(state.educationCatalog.scholarships.length,1);
  assert.equal(JSON.stringify({users:state.users,employees:state.employees,students:state.students,applications:state.applications,invoices:state.invoices,rows:state.websiteCatalogRows,snapshots:state.websiteCatalogSnapshots}),protectedRows);
  const restored=await restoreBackupToIsolatedDatabase(db,args.runId,restore);assert.equal(restored.length,3);
  assert.deepEqual((await restore.collection('large_documents').findOne({_id:'large'})).binary.buffer,binary);
  const original=await restore.collection('app_state').findOne({_id:'default'});assert.equal(original.payload.educationCatalog.programs[0].id,'old-program');assert.ok(original.payload.users[0].createdAt instanceof Date);assert.ok(original.payload.users[0].attachmentId instanceof ObjectId);
  await assert.rejects(()=>restoreBackupToIsolatedDatabase(db,args.runId,db));
  const filesBefore=await db.collection('maintenance_backups.files').countDocuments();await runCatalogMaintenance(args);assert.equal(await db.collection('maintenance_backups.files').countDocuments(),filesBefore);
  await db.collection('maintenance_backup_runs').insertOne({_id:'failed_backup_test',status:'failed'});await assert.rejects(()=>createVerifiedBackup(db,'failed_backup_test'));
 }finally{await client.close();}
});
