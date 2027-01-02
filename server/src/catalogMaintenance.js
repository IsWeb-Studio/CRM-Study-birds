import {BSON,GridFSBucket} from 'mongodb';
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';

const excluded=new Set(['maintenance_backups.files','maintenance_backups.chunks','maintenance_backup_runs','catalog_maintenance_runs']);
const counts=value=>Object.fromEntries(['universities','programs','studyFields','specialties'].map(key=>[key,Array.isArray(value?.[key])?value[key].length:0]));

async function consumeBackup(bucket,entry,onDocument=()=>{}) {
  const hash=createHash('sha256');let bytes=0,count=0,header=Buffer.alloc(4),headerBytes=0,document=null,used=0;
  await pipeline(bucket.openDownloadStream(entry.fileId),createGunzip(),async source=>{
    for await(const chunk of source) {
      hash.update(chunk);bytes+=chunk.length;let offset=0;
      while(offset<chunk.length) {
        if(!document) {
          const length=Math.min(4-headerBytes,chunk.length-offset);chunk.copy(header,headerBytes,offset,offset+length);headerBytes+=length;offset+=length;
          if(headerBytes<4)continue;
          const size=header.readInt32LE(0);if(size<5 || size>16*1024*1024)throw new Error('Invalid BSON document in backup');
          document=Buffer.allocUnsafe(size);header.copy(document);used=4;
        }
        const length=Math.min(document.length-used,chunk.length-offset);chunk.copy(document,used,offset,offset+length);used+=length;offset+=length;
        if(used===document.length){await onDocument(BSON.deserialize(document));count++;document=null;used=0;headerBytes=0;}
      }
    }
  },{signal:AbortSignal.timeout(180_000)});
  if(document || headerBytes || bytes!==entry.bytes || count!==entry.count || hash.digest('hex')!==entry.sha256)throw new Error('Backup verification failed');
}
export async function verifyBackupCollection(bucket,entry) {return consumeBackup(bucket,entry);}

export async function restoreBackupToIsolatedDatabase(sourceDb,runId,targetDb) {
  if(sourceDb.client!==targetDb.client || !/^restore_[a-zA-Z0-9_-]+$/.test(targetDb.databaseName) || targetDb.databaseName===sourceDb.databaseName)throw new Error('Restore requires a separate restore_ database');
  const manifest=await sourceDb.collection('maintenance_backup_runs').findOne({_id:runId,status:'verified'});
  if(!manifest)throw new Error('Verified backup not found');
  if((await targetDb.listCollections({},{nameOnly:true}).toArray()).length)throw new Error('Restore destination must be empty');
  const bucket=new GridFSBucket(sourceDb,{bucketName:'maintenance_backups'});
  for(const entry of manifest.collections) {
    if(manifest.format==='study-birds-mongo-snapshot-v1') {
      const actual=await collectionFingerprint(sourceDb.collection(entry.collection));
      if(actual.count!==entry.count || actual.bytes!==entry.bytes || actual.sha256!==entry.sha256)throw new Error('Backup fingerprint mismatch');
      await sourceDb.collection(entry.collection).aggregate([{$out:{db:targetDb.databaseName,coll:entry.name}}]).toArray();
      for(const index of entry.indexes.filter(row=>row.name!=='_id_')){const {key,v,ns,...options}=index;await targetDb.collection(entry.name).createIndex(key,options);}
      continue;
    }
    await verifyBackupCollection(bucket,entry);
    await targetDb.createCollection(entry.name);
    await consumeBackup(bucket,entry,document=>targetDb.collection(entry.name).insertOne(document));
    for(const index of entry.indexes.filter(row=>row.name!=='_id_')) {
      const {key,v,ns,...options}=index;await targetDb.collection(entry.name).createIndex(key,options);
    }
  }
  return manifest.collections.map(({name,count})=>({name,count}));
}

async function collectionFingerprint(collection,session) {
  const hash=createHash('sha256');let count=0,bytes=0;
  const cursor=collection.aggregate([
    {$project:{_id:0,idHash:{$toHashedIndexKey:'$_id'},hash:{$toHashedIndexKey:'$$ROOT'},bytes:{$bsonSize:'$$ROOT'}}},
    {$sort:{idHash:1,hash:1,bytes:1}},
  ],{...(session?{session}:{}),maxTimeMS:60_000});
  for await(const row of cursor){hash.update(`${row.idHash}:${row.hash}:${row.bytes}\n`);count++;bytes+=row.bytes;}
  return {count,bytes,sha256:hash.digest('hex')};
}

// MongoDB copies BSON on the server using one snapshot timestamp. Native
// document fingerprints and sizes verify each immutable backup collection.
export async function createVerifiedBackup(db,runId) {
  const manifests=db.collection('maintenance_backup_runs');
  const existing=await manifests.findOne({_id:runId,status:'verified'});if(existing)return existing;
  if(await manifests.findOne({_id:runId}))throw new Error('Backup run exists but is not verified; use a new run id');
  await manifests.insertOne({_id:runId,status:'creating',database:db.databaseName,createdAt:new Date()});
  const names=(await db.listCollections({type:'collection'},{nameOnly:true}).toArray()).map(row=>row.name).filter(name=>!excluded.has(name) && !name.startsWith('maintenance_snapshot_')).sort();
  const prefix='maintenance_snapshot_'+createHash('sha256').update(runId).digest('hex').slice(0,16)+'_';
  const session=db.client.startSession({snapshot:true});const collections=[];
  try {
    for(const name of names) {
      const target=prefix+name;
      await manifests.updateOne({_id:runId},{$set:{stage:'copying',currentCollection:name}});
      const expected=await collectionFingerprint(db.collection(name),session);
      await db.collection(name).aggregate([{$out:{db:db.databaseName,coll:target}}],{session,maxTimeMS:60_000}).toArray();
      await manifests.updateOne({_id:runId},{$set:{stage:'verifying',currentCollection:name}});
      const actual=await collectionFingerprint(db.collection(target));
      if(JSON.stringify(expected)!==JSON.stringify(actual))throw new Error('Backup fingerprint mismatch');
      collections.push({name,collection:target,...actual,indexes:await db.collection(name).listIndexes().toArray()});
      await manifests.updateOne({_id:runId},{$set:{collections}});
      console.log('Backup collection verified',{collection:name,count:actual.count,bytes:actual.bytes});
    }
    const manifest={status:'verified',format:'study-birds-mongo-snapshot-v1',consistentSnapshot:true,snapshotTime:session.snapshotTime,collections,verifiedAt:new Date()};
    await manifests.updateOne({_id:runId},{$set:manifest});return {...manifest,_id:runId,database:db.databaseName};
  }catch(error){await manifests.updateOne({_id:runId},{$set:{status:'failed',error:error.name,code:error.code || null,message:String(error.message).replace(/(?:mongodb(?:\+srv)?|https?):\/\/\S+/g,'[URL]').slice(0,300)}});throw error;}
  finally{await session.endSession();}
}

// Only independent legacy catalog branches are touched. Site mirrors, links,
// student records, applications, invoices, people and settings are preserved.
export function clearLegacyCatalog(data,runId) {
  const before={active:counts(data.educationCatalog),archive:counts(data.websiteCatalogArchive)};
  for(const key of ['educationCatalog','websiteCatalogArchive']) {
    if(!data[key])continue;
    for(const field of ['universities','programs','studyFields','specialties'])if(Array.isArray(data[key][field]))data[key][field]=[];
  }
  if(data.websiteCatalogArchive)data.websiteCatalogArchive.backupRunId=runId;
  data.legacyCatalogCleanup={runId,at:new Date().toISOString(),counts:before};
  return before;
}

export async function runCatalogMaintenance({db,readDb,mutateDb,runId}) {
  if(!/^[a-zA-Z0-9_-]{8,100}$/.test(runId))throw new Error('Invalid maintenance run id');
  const jobs=db.collection('catalog_maintenance_runs');
  if(await jobs.findOne({_id:runId,status:'complete'}))return;
  await jobs.updateOne({_id:runId},{$set:{status:'backing-up',startedAt:new Date()}},{upsert:true});
  try {
    const backup=await createVerifiedBackup(db,runId);
    if(!backup.consistentSnapshot || backup.status!=='verified')throw new Error('Verified snapshot backup required');
    const source=await readDb();
    const branchKeys=['users','employees','students','applications','invoices','payments','leads'];
    const protectedCounts=Object.fromEntries(branchKeys.map(key=>[key,source[key]?.length || 0]));
    const removed=await mutateDb(data=>clearLegacyCatalog(data,runId));
    await jobs.updateOne({_id:runId},{$set:{status:'complete',backupId:runId,removed,protectedCounts,finishedAt:new Date()}});
  }catch(error){await jobs.updateOne({_id:runId},{$set:{status:'failed',error:error.name,finishedAt:new Date()}});throw error;}
}
