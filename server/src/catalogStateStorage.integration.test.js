import test from 'node:test';
import assert from 'node:assert/strict';
import {MongoClient, BSON, GridFSBucket, ObjectId} from 'mongodb';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {createCatalogStateStorage} from './catalogStateStorage.js';
import {mountWebsiteRoutes} from './integrations/website/website.service.js';
import {createAtomicDbAdapter} from './integrations/website/atomicDbAdapter.js';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const uri = process.env.CATALOG_STORAGE_TEST_URI;
test('old v1 catalog versions hydrate and v2 preserves dates and BSON identities', {skip: !uri}, async () => {
  const client=await new MongoClient(uri).connect();
  try {
    const db=client.db('catalog_encoding_compatibility'),namespace='fixture';
    const original={websiteCatalogArchive:{date:new Date('2026-01-01'),id:new ObjectId(),price:4500}};
    const bytes=Buffer.from(BSON.EJSON.stringify(original,{relaxed:false}));
    const bucket=new GridFSBucket(db,{bucketName:'catalog_state'}),upload=bucket.openUploadStream('old-version');
    await new Promise((resolve,reject)=>{upload.once('finish',resolve);upload.once('error',reject);upload.end(gzipSync(bytes));});
    const reference={namespace,fileId:upload.id,encoding:'ejson-gzip-v1',bytes:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};
    const old={payload:{settings:{}},catalogState:reference};
    const store=createCatalogStateStorage(db,namespace),data=await store.hydrate(old);
    assert.deepEqual(data.websiteCatalogArchive,original.websiteCatalogArchive);
    const next=await store.prepare({...data,websiteCatalogArchive:{...data.websiteCatalogArchive,price:4600}});
    assert.equal(next.reference.encoding,'ejson-gzip-v2');
    const restored=await createCatalogStateStorage(db,namespace).hydrate({payload:next.payload,catalogState:next.reference});
    assert(restored.websiteCatalogArchive.date instanceof Date);
    assert(restored.websiteCatalogArchive.id.equals(original.websiteCatalogArchive.id));
    assert.equal(restored.websiteCatalogArchive.price,4600);
    assert.deepEqual(data.websiteCatalogArchive,original.websiteCatalogArchive);
  } finally {await client.close();}
});
test('7586 program requests and verified catalog writes fit the production 256MiB heap', {skip: !uri,timeout:60000}, async () => {
  const child=spawn(process.execPath,['--max-old-space-size=256',fileURLToPath(new URL('./integrations/website/catalogMemory.fixture.js',import.meta.url))],{windowsHide:true,env:{...process.env,CATALOG_STORAGE_TEST_URI:uri,NODE_OPTIONS:''},stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{output+=chunk;});
  const code=await new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});
  assert.equal(code,0,output);
  const metric=JSON.parse(output.trim().split(/\r?\n/).at(-1));
  assert.equal(metric.programs,7586);assert(metric.peakHeapMiB<240);
  console.log('Catalog memory regression:',JSON.stringify(metric));
});
test('large catalog roundtrip, restart, failed commit and integrity protection', {skip: !uri}, async () => {
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/);
  const client = await new MongoClient(uri).connect();
  const db = client.db('catalog_storage_isolated');
  try {
    const namespace = JSON.stringify(['app_state', 'default']);
    const storage = createCatalogStateStorage(db, namespace);
    const original = {
      users: [], leads: [{id: 'keep-lead'}], students: [], applications: [], settings: {},
      invoices: [{id: 'keep-invoice', amount: 100}], messages: [{id: 'keep-message'}],
      websiteCatalogRows: {studyFields: {data: {rows: Array.from({length: 1703}, (_, i) => ({id: String(i), description: 'x'.repeat(11000)}))}}},
      websiteCatalogSnapshots: {company: {catalog: {updatedAt: new Date('2026-01-01')}}},
      websiteCatalogArchive: [{id: 'keep-archive', previous: {name: 'Historical program'}}]
    };
    assert(Buffer.byteLength(JSON.stringify(original)) > 17 * 1024 * 1024);
    const prepared = await storage.prepare(original);
    assert(BSON.calculateObjectSize(prepared.payload) < 1000);
    const collection = db.collection('app_state');
    await collection.insertOne({_id: 'default', payload: prepared.payload, catalogState: prepared.reference});
    prepared.committed();
    const saved = await collection.findOne({_id: 'default'});
    assert.deepEqual(await createCatalogStateStorage(db, namespace).hydrate(saved), original);
    assert.equal((await storage.prepare({...original, invoices: [{id: 'new-invoice'}]})).reference.fileId.toString(), prepared.reference.fileId.toString());
    const modified = {...original, websiteCatalogArchive: [...original.websiteCatalogArchive, {id: 'new-archive'}]};
    const uncommitted = await storage.prepare(modified);
    // A failed main-state write must not switch the active reference.
    assert.notEqual(uncommitted.reference.fileId.toString(), prepared.reference.fileId.toString());
    assert.equal((await storage.prepare(original)).reference.fileId.toString(), prepared.reference.fileId.toString());
    assert.deepEqual(await createCatalogStateStorage(db, namespace).hydrate(saved), original);
    const rolled = {...saved, payload: {...saved.payload, websiteCatalogArchive: [{id: 'rolling-deploy-new'}]}};
    const hydrated = await createCatalogStateStorage(db, namespace).hydrate(rolled);
    assert.equal(hydrated.websiteCatalogArchive[0].id, 'rolling-deploy-new');
    assert.equal(hydrated.websiteCatalogRows.studyFields.data.rows.length, 1703);
    await assert.rejects(createCatalogStateStorage(db, 'other-state').hydrate(saved), /Invalid catalog state reference/);
    await assert.rejects(createCatalogStateStorage(db, namespace).hydrate({...saved, catalogState: {...saved.catalogState, digest: 'wrong'}}), /integrity check/);
    assert.equal(await db.collection('catalog_state.files').countDocuments(), 2);
  } finally { await client.close(); }
});

test('transactional adapter retains external catalog state across writes and conflicts', {skip: !uri}, async () => {
  const client = await new MongoClient(uri).connect();
  try {
    const db = client.db('catalog_atomic_isolated');
    const options = {db, client, id: 'default', stateCollection: 'app_state', readModels: [],
      createEmpty: () => ({users: [], settings: {}}), validate: value => !!value.settings,
      normalizeCatalog: value => value || {programs: []}, importCatalog: async () => ({programs: []})};
    const first = createAtomicDbAdapter(options), second = createAtomicDbAdapter(options);
    const initial = await first.fresh();
    const data = {...initial, websiteCatalogArchive: {programs: [{id: 'keep-history'}]},
      websiteCatalogRows: {data: 'z'.repeat(18 * 1024 * 1024)}};
    await first.write(data, {base: initial});
    const left = await first.fresh(), right = await second.fresh();
    await first.write({...left, settings: {name: 'First writer'}}, {base: left});
    await assert.rejects(second.write({...right, settings: {name: 'Stale writer'}, websiteCatalogArchive: {programs: []}}, {base: right}), {status: 409});
    const restored = await createAtomicDbAdapter(options).fresh();
    assert.deepEqual(restored.websiteCatalogArchive, data.websiteCatalogArchive);
    assert.equal(restored.websiteCatalogRows.data.length, 18 * 1024 * 1024);
    assert.equal(restored.settings.name, 'First writer');
    assert(BSON.calculateObjectSize(await db.collection('app_state').findOne({_id: 'default'})) < 2000);
  } finally {await client.close();}
});

test('actual db writer migrates inline legacy data and survives a fresh module read', {skip: !uri}, async () => {
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB_NAME = 'catalog_db_writer_isolated';
  process.env.MONGODB_DOCUMENT_ID = 'default';
  process.env.CRM_ATOMIC_STORAGE_ENABLED = 'false';
  const client = await new MongoClient(uri).connect();
  const collection = client.db(process.env.MONGODB_DB_NAME).collection('app_state');
  const original = {users: [], leads: [{id: 'keep'}], students: [], applications: [], settings: {},
    educationCatalog: {universities: [{id: 'keep-university', name: 'Fixture university'}], programs: [], scholarships: []},
    websiteCatalogRows: {old: {rows: ['legacy']}}, websiteCatalogArchive: [{id: 'archived'}]};
  try {
    await collection.insertOne({_id: 'default', payload: original});
    const app = await import('./db.js?storage-test');
    assert.deepEqual(await app.readDb(), original);
    let record = await collection.findOne({_id: 'default'});
    assert(record.catalogState.fileId);
    assert.equal(record.payload.websiteCatalogRows, undefined);
    await app.mutateDb(draft => {
      draft.websiteCatalogRows.studyFields = {rows: Array.from({length: 1703}, (_, i) => ({id: String(i), text: 'y'.repeat(11000)}))};
    });
    record = await collection.findOne({_id: 'default'});
    assert(BSON.calculateObjectSize(record) < 2000);
    const restarted = await import('./db.js?storage-test-restart');
    const logical = await restarted.readDb();
    assert.equal(logical.websiteCatalogRows.studyFields.rows.length, 1703);
    assert.deepEqual(logical.websiteCatalogArchive, original.websiteCatalogArchive);
    assert.deepEqual(logical.leads, original.leads);
    // Exercise the exact gateway that failed in production: a successful remote
    // response must also survive persisting its larger-than-16MiB cache.
    const routes = [];
    const router = Object.fromEntries(['get', 'post', 'put'].map(method => [method, (...args) => routes.push(args)]));
    const rows = logical.websiteCatalogRows.studyFields.rows;
    mountWebsiteRoutes(router, {allowAction: () => () => {}, allowModule: () => () => {},
      readDb: restarted.readDb, mutateDb: restarted.mutateDb,
      client: {resource: async () => ({rows}), request: async () => ({})}});
    const handler = routes.find(row => row[0] === '/api/integrations/website/requests/:resource').at(-1);
    let result, error;
    await handler({params: {resource: 'studyFields'}, user: {companyId: 'company-test', role: 'admin'}},
      {json: value => {result = value;}}, value => {error = value;});
    assert.equal(error, undefined);
    assert.equal(result.rows.length, 1703);
    assert.equal((await restarted.readDb()).websiteCatalogRows[JSON.stringify(['company-test', 'studyFields'])].data.rows.length, 1703);
  } finally { await client.close(); }
});

test('startup migration preserves concurrent business writes without waiting for global idle', {skip: !uri}, async () => {
  process.env.MONGODB_URI = uri;
  process.env.MONGODB_DB_NAME = 'catalog_migration_concurrent';
  process.env.MONGODB_DOCUMENT_ID = 'default';
  process.env.CRM_ATOMIC_STORAGE_ENABLED = 'false';
  const client = await new MongoClient(uri).connect();
  const db = client.db(process.env.MONGODB_DB_NAME), state = db.collection('app_state');
  let stop = false, writes = 0;
  try {
    await db.collection('education_catalog').insertOne({_id: 'default', catalog: {universities: [{id: 'fixture'}], programs: [], scholarships: []}});
    await state.insertOne({_id: 'default', payload: {users: [], leads: [{id: 'keep'}], students: [], applications: [], settings: {concurrentWrites: 0},
      educationCatalog: {universities: [], programs: [], scholarships: []}, websiteCatalogRows: {legacy: 'a'.repeat(11 * 1024 * 1024)}, websiteCatalogArchive: {id: 'keep-history'}}});
    const writer = (async () => {
      while (!stop) {
        await state.updateOne({_id: 'default'}, {$inc: {'payload.settings.concurrentWrites': 1}, $set: {updatedAt: new Date().toISOString()}});
        writes++;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
    })();
    try {
      const app = await import('./db.js?concurrent-catalog-migration');
      const logical = await app.readDb();
      assert.equal(logical.websiteCatalogRows.legacy.length, 11 * 1024 * 1024);
      assert.equal(logical.websiteCatalogArchive.id, 'keep-history');
      assert(logical.settings.concurrentWrites > 0);
    } finally {stop = true; await writer;}
    const saved = await state.findOne({_id: 'default'});
    assert.equal(saved.payload.settings.concurrentWrites, writes);
    assert(saved.catalogState.fileId);
    assert.equal(saved.payload.websiteCatalogRows, undefined);
    assert.deepEqual(saved.payload.leads, [{id: 'keep'}]);
  } finally {await client.close();}
});
