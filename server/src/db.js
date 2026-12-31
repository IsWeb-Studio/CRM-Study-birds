import {createAtomicDbAdapter} from './integrations/website/atomicDbAdapter.js';
import backupGate from './integrations/website/twoWay/syncBackupGate.cjs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import fs from 'node:fs/promises';
import mutationQueue from './integrations/website/twoWay/safeMutationQueue.cjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import {createCatalogStateStorage, catalogStateFields} from './catalogStateStorage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mongoUri = String(process.env.MONGODB_URI || '').trim();
const mongoDbName = String(process.env.MONGODB_DB_NAME || 'eduglobal_crm').trim() || 'eduglobal_crm';
const mongoCollectionName = String(process.env.MONGODB_COLLECTION || 'app_state').trim() || 'app_state';
const mongoDocumentId = String(process.env.MONGODB_DOCUMENT_ID || 'default').trim() || 'default';
const unifiedCatalogImportFile = path.join(__dirname, '..', 'data', 'imports', 'easy-apply-unified-catalog-2026-08-02.json');

if (!mongoUri) {
  throw new Error('MONGODB_URI is required. The server now supports MongoDB only.');
}

let mongoClient;
let mongoCollectionPromise;
let dbCache;
let dbCacheExpiresAt = 0;
let dbCachePromise;
let catalogStateStorage;
async function getCatalogStateStorage() {
  return catalogStateStorage ||= createCatalogStateStorage(await getMongoDbHandle(), JSON.stringify([mongoCollectionName, mongoDocumentId]));
}
const dbCacheTtlMs = Math.max(1_000, Number(process.env.DB_CACHE_TTL_MS || 300_000));
const atomicEnabled=process.env.CRM_ATOMIC_STORAGE_ENABLED==='true';
let atomicAdapterPromise,activeAtomicAdapter;
async function atomicAdapter(){
 if(!atomicAdapterPromise)atomicAdapterPromise=(async()=>{
  await backupGate.assertBackups();
  await getMongoCollection();const db=mongoClient.db(mongoDbName);
  const hello=await db.command({hello:1});if(!hello.setName && hello.msg!=='isdbgrid')throw new Error('Atomic storage requires a replica set or sharded cluster');
  activeAtomicAdapter=createAtomicDbAdapter({db,client:mongoClient,id:mongoDocumentId,stateCollection:mongoCollectionName,readModels:[...readModelCollections],createEmpty:createEmptyDb,validate:isValidAppDbShape,normalizeCatalog:normalizeEducationCatalog,importCatalog:readUnifiedCatalogImport});return activeAtomicAdapter;
 })().catch(error=>{atomicAdapterPromise=null;throw error;});
 return atomicAdapterPromise;
}
const emptyEducationCatalog = () => ({ universities: [], programs: [], scholarships: [] });
let educationCatalogCache;
let educationCatalogSnapshot = '';
const catalogueDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readModelCollections = new Set([
  'leads',
  'students',
  'conversations',
  'applications',
  'invoices',
  'payments',
  'messages',
  'connectedChannels'
]);
let readModelsReady = false;
let readModelSnapshots = new Map();

function createEmptyDb() {
  return {
    activities: [],
    applications: [],
    attendance: [],
    broadcasts: [],
    callSchedules: [],
    companies: [],
    connectedChannels: [],
    contactChannelIdentities: [],
    conversations: [],
    dailyReports: [],
    educationCatalog: {
      universities: [],
      programs: [],
      scholarships: []
    },
    employees: [],
    executiveActions: [],
    integrationAuditLogs: [],
    invoices: [],
    leads: [],
    leaveRequests: [],
    messages: [],
    metaIntegrations: [],
    metaPendingSessions: [],
    monthlyRevenue: [],
    oauthStates: [],
    payments: [],
    receptionLogs: [],
    receptionState: {},
    reminders: [],
    responseScripts: [],
    settings: {},
    students: [],
    tasks: [],
    userNotifications: [],
    users: [],
    webhookEvents: [],
    whatsAppTemplates: []
  };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidAppDbShape(value) {
  return isPlainObject(value)
    && Array.isArray(value.users)
    && Array.isArray(value.leads)
    && Array.isArray(value.students)
    && Array.isArray(value.applications)
    && isPlainObject(value.settings);
}

function hasEducationCatalogEntries(value) {
  return Boolean(value)
    && (Array.isArray(value.universities) && value.universities.length > 0
      || Array.isArray(value.programs) && value.programs.length > 0
      || Array.isArray(value.scholarships) && value.scholarships.length > 0);
}

async function readUnifiedCatalogImport() {
  const raw = await fs.readFile(unifiedCatalogImportFile, 'utf8');
  const imported = JSON.parse(raw);
  return {
    universities: Array.isArray(imported.universities) ? imported.universities : [],
    programs: Array.isArray(imported.programs) ? imported.programs : [],
    scholarships: Array.isArray(imported.scholarships) ? imported.scholarships : []
  };
}

function normalizeEducationCatalog(value) {
  return {
    universities: Array.isArray(value?.universities) ? value.universities : [],
    programs: Array.isArray(value?.programs) ? value.programs : [],
    scholarships: Array.isArray(value?.scholarships) ? value.scholarships : []
  };
}

async function getMongoCollection() {
  if (!mongoCollectionPromise) {
    mongoClient = new MongoClient(mongoUri);
    mongoCollectionPromise = mongoClient.connect()
      .then(client => client.db(mongoDbName).collection(mongoCollectionName));
  }

  return mongoCollectionPromise;
}

export async function getMongoDbHandle() {
  if (!mongoClient) await getMongoCollection();
  return mongoClient.db(mongoDbName);
}

async function getEducationCatalog(legacyCatalog) {
  if (educationCatalogCache) return educationCatalogCache;

  const collection = (await getMongoDbHandle()).collection('education_catalog');
  const record = await collection.findOne({ _id: mongoDocumentId });
  let catalog = record?.catalog;

  if (!record && !hasEducationCatalogEntries(catalog)) {
    catalog = hasEducationCatalogEntries(legacyCatalog)
      ? legacyCatalog
      : await readUnifiedCatalogImport().catch(() => emptyEducationCatalog());
    catalog = normalizeEducationCatalog(catalog);
    await collection.updateOne(
      { _id: mongoDocumentId },
      { $set: { catalog, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );
  }

  educationCatalogCache = normalizeEducationCatalog(catalog);
  educationCatalogSnapshot = catalogueDigest(educationCatalogCache);
  return educationCatalogCache;
}

async function syncEducationCatalog(catalog) {
  if(catalog === educationCatalogCache)return;
  const normalized = normalizeEducationCatalog(catalog);
  const snapshot = catalogueDigest(normalized);
  if (snapshot === educationCatalogSnapshot) return;

  await (await getMongoDbHandle()).collection('education_catalog').updateOne(
    { _id: mongoDocumentId },
    { $set: { catalog: normalized, updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
  educationCatalogCache = normalized;
  educationCatalogSnapshot = snapshot;
}

async function syncReadModel(db, name, rows) {
  const collection = db.collection(`read_${name}`);
  const normalizedRows = Array.isArray(rows) ? rows : [];
  const ids = normalizedRows.map(row => row.id).filter(Boolean);

  if (ids.length) {
    await collection.bulkWrite(normalizedRows.map(row => ({
      replaceOne: {
        filter: { id: row.id },
        replacement: row,
        upsert: true
      }
    })), { ordered: false });
    await collection.deleteMany({ id: { $nin: ids } });
  } else {
    await collection.deleteMany({});
  }

  readModelSnapshots.set(name, normalizedRows);
}

async function ensureReadModels(data) {
  const db = await getMongoDbHandle();

  for (const name of readModelCollections) {
    const collection = db.collection(`read_${name}`);
    await collection.createIndex({ companyId: 1, updatedAt: -1 });
    if(name==='leads')await collection.createIndex({ companyId: 1, updatedAt: -1, createdAt: -1 });
    await collection.createIndex({ companyId: 1, createdAt: -1 });
    await collection.createIndex({ companyId: 1, id: 1 }, { unique: true });
  }

  await db.collection('read_conversations').createIndex({ companyId: 1, lastMessageAt: -1 });
  await db.collection('read_conversations').createIndex({ companyId: 1, status: 1, assignedUserId: 1, priority: 1, lastMessageAt: -1 });
  await db.collection('read_students').createIndex({ companyId: 1, name: 1 });
  await db.collection('read_leads').createIndex({ companyId: 1, name: 1 });
  await db.collection('read_applications').createIndex({ companyId: 1, studentId: 1 });
  await db.collection('read_invoices').createIndex({ companyId: 1, studentId: 1 });
  await db.collection('read_payments').createIndex({ companyId: 1, invoiceId: 1 });
  await db.collection('read_messages').createIndex({ companyId: 1, conversationId: 1, createdAt: -1 });

  for (const name of readModelCollections) {
    await syncReadModel(db, name, data[name]);
  }
  readModelsReady = true;
}

async function syncChangedReadModels(data) {
  if (!readModelsReady) return ensureReadModels(data);

  const db = await getMongoDbHandle();
  for (const name of readModelCollections) {
    const rows = Array.isArray(data[name]) ? data[name] : [];
    if (rows !== readModelSnapshots.get(name) && !isDeepStrictEqual(rows, readModelSnapshots.get(name))) {
      await syncReadModel(db, name, rows);
    } else readModelSnapshots.set(name, rows);
  }
}

export async function getReadModelCollection(name) {
  if(atomicEnabled)return (await atomicAdapter()).readCollection(name);
  if (!readModelCollections.has(name)) throw new Error(`Unsupported read model: ${name}`);
  if (!readModelsReady) {
    const data = await readMongoDb();
    await ensureReadModels(data);
  }
  return (await getMongoDbHandle()).collection(`read_${name}`);
}

async function readMongoDbUncached() {

  const collection = await getMongoCollection();
  const record = await collection.findOne({ _id: mongoDocumentId });

  if (isValidAppDbShape(record?.payload)) {
    const payload = await (await getCatalogStateStorage()).hydrate(record);
    const inlineFields = catalogStateFields.filter(key => Object.hasOwn(record.payload, key));
    if (inlineFields.length) {
      const prepared = await (await getCatalogStateStorage()).prepare(payload);
      // Move only catalog fields. Other requests can update the business state
      // during a rolling deployment without starving or being overwritten by us.
      const filter = {_id: mongoDocumentId};
      for (const key of catalogStateFields) filter[`payload.${key}`] = Object.hasOwn(record.payload, key)
        ? {$eq: record.payload[key]} : {$exists: false};
      const migrated = await collection.updateOne(filter, {
        $set: {catalogState: prepared.reference},
        $unset: Object.fromEntries(inlineFields.map(key => [`payload.${key}`, '']))
      });
      if (migrated.matchedCount) prepared.committed();
      return readMongoDbUncached();
    }
    const legacyCatalog = payload.educationCatalog;
    payload.educationCatalog = await getEducationCatalog(legacyCatalog);
    if (hasEducationCatalogEntries(legacyCatalog)) {
      // Compare the observed timestamp so a startup migration cannot overwrite
      // requests still being handled by the previous rolling-deploy instance.
      return writeMongoDb(payload, record);
    }
    dbCache = payload;
    dbCacheExpiresAt = Date.now() + dbCacheTtlMs;
    return dbCache;
  }

  const empty = createEmptyDb();
  try {
    empty.educationCatalog = await readUnifiedCatalogImport();
  } catch {
    // Keep the empty catalog shape if the import file is not available.
  }
  await writeMongoDb(empty);
  return empty;
}

async function readMongoDb() {
  if (dbCache && Date.now() < dbCacheExpiresAt) return dbCache;
  if (dbCachePromise) return dbCachePromise;

  dbCachePromise = readMongoDbUncached();
  try {
    return await dbCachePromise;
  } finally {
    dbCachePromise = undefined;
  }
}

async function writeMongoDb(data, migrationRecord) {
  const collection = await getMongoCollection();
  await syncEducationCatalog(data.educationCatalog);
  const prepared = await (await getCatalogStateStorage()).prepare(data);
  const storagePayload = { ...prepared.payload, educationCatalog: emptyEducationCatalog() };

  const result = await collection.updateOne(
    { _id: mongoDocumentId, ...(migrationRecord ? {updatedAt: Object.hasOwn(migrationRecord, 'updatedAt') ? migrationRecord.updatedAt : {$exists: false}} : {}) },
    {
      $set: {
        payload: storagePayload,
        catalogState: prepared.reference,
        updatedAt: new Date().toISOString()
      }
    },
    { upsert: !migrationRecord }
  );
  if (migrationRecord && !result.matchedCount) return readMongoDbUncached();
  prepared.committed();

  // Keep the high-traffic entities queryable without changing legacy writers at once.
  await syncChangedReadModels(data);

  dbCache = data;
  dbCacheExpiresAt = Date.now() + dbCacheTtlMs;

  return data;
}

export async function readDb() {
  if(atomicEnabled)return (await atomicAdapter()).read();
  return readMongoDb();
}

export async function warmDbCache() {
  await readDb();
}

export async function writeDb(data,options) {
  if(atomicEnabled)return (await atomicAdapter()).write(data,options);
  return writeMongoDb(data);
}

export const mutateDb = mutationQueue.createMutationQueue({
  read: atomicEnabled?async()=>(await atomicAdapter()).fresh():readDb,
  needsWrite: atomicEnabled?base=>activeAtomicAdapter?.needsWrite(base):()=>false,
  write: writeDb,
  onFailure: async () => {
    if(atomicEnabled && atomicAdapterPromise)(await atomicAdapterPromise.catch(()=>null))?.invalidate();
    dbCache = undefined;
    dbCacheExpiresAt = 0;
    dbCachePromise = undefined;
  },
});

export function isMongoDbEnabled() {
  return true;
}
