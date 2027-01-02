import {BSON,GridFSBucket} from 'mongodb';
import {createHash} from 'node:crypto';
import {createGzip,createGunzip} from 'node:zlib';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const excluded=new Set(['maintenance_backups.files','maintenance_backups.chunks','maintenance_backup_runs','catalog_maintenance_runs']);
const counts=value=>Object.fromEntries(['universities','programs','studyFields','specialties'].map(key=>[key,Array.isArray(value?.[key])?value[key].length:0]));

export async function verifyBackupCollection(bucket,entry) {
  const hash=createHash('sha256');let bytes=0,count=0,pending=Buffer.alloc(0);
  for await(const chunk of bucket.openDownloadStream(entry.fileId).pipe(createGunzip())) {
    hash.update(chunk);bytes+=chunk.length;pending=Buffer.concat([pending,chunk]);
    while(pending.length>=4) {
      const size=pending.readInt32LE(0);
      if(size<5 || size>16*1024*1024)throw new Error('Invalid BSON document in backup');
      if(pending.length<size)break;
      BSON.deserialize(pending.subarray(0,size));count++;pending=pending.subarray(size);
    }
  }
  if(pending.length || bytes!==entry.bytes || count!==entry.count || hash.digest('hex')!==entry.sha256)throw new Error('Backup verification failed');
}

export async function restoreBackupToIsolatedDatabase(sourceDb,runId,targetDb) {
  if(sourceDb.client!==targetDb.client || !/^restore_[a-zA-Z0-9_-]+$/.test(targetDb.databaseName) || targetDb.databaseName===sourceDb.databaseName)throw new Error('Restore requires a separate restore_ database');
  const manifest=await sourceDb.collection('maintenance_backup_runs').findOne({_id:runId,status:'verified'});
  if(!manifest)throw new Error('Verified backup not found');
  if((await targetDb.listCollections({},{nameOnly:true}).toArray()).length)throw new Error('Restore destination must be empty');
  const bucket=new GridFSBucket(sourceDb,{bucketName:'maintenance_backups'});
  for(const entry of manifest.collections) {
    await verifyBackupCollection(bucket,entry);
    await targetDb.createCollection(entry.name);
    let pending=Buffer.alloc(0),count=0;
    for await(const chunk of bucket.openDownloadStream(entry.fileId).pipe(createGunzip())) {
      pending=Buffer.concat([pending,chunk]);
      while(pending.length>=4 && pending.length>=pending.readInt32LE(0)) {
        const size=pending.readInt32LE(0);await targetDb.collection(entry.name).insertOne(BSON.deserialize(pending.subarray(0,size)));pending=pending.subarray(size);count++;
      }
    }
    if(count!==entry.count || pending.length)throw new Error('Restore count mismatch');
    for(const index of entry.indexes.filter(row=>row.name!=='_id_')) {
      const {key,v,ns,...options}=index;await targetDb.collection(entry.name).createIndex(key,options);
    }
  }
  return manifest.collections.map(({name,count})=>({name,count}));
}

// One snapshot session pins all collection reads to the same cluster timestamp.
// Credentials and document contents never enter logs or the manifest.
export async function createVerifiedBackup(db,runId) {
  const manifests=db.collection('maintenance_backup_runs');
  const existing=await manifests.findOne({_id:runId,status:'verified'});
  if(existing)return existing;
  if(await manifests.findOne({_id:runId}))throw new Error('Backup run exists but is not verified; use a new run id');
  await manifests.insertOne({_id:runId,status:'creating',database:db.databaseName,createdAt:new Date()});
  const names=(await db.listCollections({type:'collection'},{nameOnly:true}).toArray()).map(row=>row.name).filter(name=>!excluded.has(name)).sort();
  const bucket=new GridFSBucket(db,{bucketName:'maintenance_backups'});
  const session=db.client.startSession({snapshot:true});
  const collections=[];
  try {
    for(const name of names) {
      const hash=createHash('sha256');let bytes=0,count=0;
      const upload=bucket.openUploadStream(`${runId}/${name}.bson.gz`,{metadata:{runId,collection:name,format:'bson-gzip'}});
      const source=async function*(){
        for await(const raw of db.collection(name).find({},{session,raw:true,batchSize:25})) {
          const data=Buffer.isBuffer(raw)?raw:BSON.serialize(raw);hash.update(data);bytes+=data.length;count++;yield data;
        }
      };
      await pipeline(Readable.from(source()),createGzip(),upload);
      const entry={name,fileId:upload.id,count,bytes,sha256:hash.digest('hex'),indexes:await db.collection(name).listIndexes().toArray()};
      await verifyBackupCollection(bucket,entry);collections.push(entry);
    }
    const manifest={status:'verified',format:'study-birds-bson-gzip-v1',consistentSnapshot:true,snapshotTime:session.snapshotTime,collections,verifiedAt:new Date()};
    await manifests.updateOne({_id:runId},{$set:manifest});
    return {...manifest,_id:runId,database:db.databaseName};
  }catch(error){await manifests.updateOne({_id:runId},{$set:{status:'failed',error:error.name}});throw error;}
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
