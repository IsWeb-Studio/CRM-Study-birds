import {BSON,GridFSBucket} from 'mongodb';
import {createHash} from 'node:crypto';
import {createGzip,createGunzip} from 'node:zlib';
import {Readable} from 'node:stream';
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
    await verifyBackupCollection(bucket,entry);
    await targetDb.createCollection(entry.name);
    await consumeBackup(bucket,entry,document=>targetDb.collection(entry.name).insertOne(document));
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
      await manifests.updateOne({_id:runId},{$set:{stage:'exporting',currentCollection:name}});
      const hash=createHash('sha256');let bytes=0,count=0;
      const upload=bucket.openUploadStream(`${runId}/${name}.bson.gz`,{metadata:{runId,collection:name,format:'bson-gzip'}});
      const source=async function*(){
        for await(const raw of db.collection(name).find({},{session,raw:true,batchSize:1,maxTimeMS:60_000})) {
          const data=Buffer.isBuffer(raw)?raw:BSON.serialize(raw);hash.update(data);bytes+=data.length;count++;yield data;
        }
      };
      await pipeline(Readable.from(source()),createGzip({level:1}),upload,{signal:AbortSignal.timeout(180_000)});
      await manifests.updateOne({_id:runId},{$set:{stage:'verifying',currentCollection:name}});
      const entry={name,fileId:upload.id,count,bytes,sha256:hash.digest('hex'),indexes:await db.collection(name).listIndexes().toArray()};
      await verifyBackupCollection(bucket,entry);collections.push(entry);
      await manifests.updateOne({_id:runId},{$set:{collections}});
      console.log('Backup collection verified',{collection:name,count,bytes});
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
