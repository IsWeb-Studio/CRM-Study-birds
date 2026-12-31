import {BSON, GridFSBucket} from 'mongodb';
import {createHash} from 'node:crypto';
import {gzip, gunzip} from 'node:zlib';
import {promisify} from 'node:util';

export const catalogStateFields = ['websiteCatalogRows', 'websiteCatalogSnapshots', 'websiteCatalogArchive'];
const zip = promisify(gzip), unzip = promisify(gunzip);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const encoding = 'ejson-gzip-v2';
// Serialize ordinary API DTOs directly. EJSON.stringify first clones the entire
// tree, which doubles the live catalog on memory-constrained instances.
function encode(value) {
  return Buffer.from(JSON.stringify(value, function(key, item) {
    const original = this[key];
    return original instanceof Date || original?._bsontype || typeof original === 'bigint' || typeof original === 'number' && !Number.isFinite(original)
      ? BSON.EJSON.serialize(original, {relaxed: false}) : item;
  }));
}
const sameReference = (a, b) => a && b && String(a.fileId) === String(b.fileId) && a.digest === b.digest && a.bytes === b.bytes && a.namespace === b.namespace && a.encoding === b.encoding;

// Only auxiliary catalog copies move out of app_state. Immutable GridFS versions
// are retained, and their reference is committed atomically with the main state.
export function createCatalogStateStorage(db, namespace) {
  const bucket = new GridFSBucket(db, {bucketName: 'catalog_state', chunkSizeBytes: 1024 * 1024});
  let active;
  async function download(reference, decode = true) {
    if (reference.namespace !== namespace || !['ejson-gzip-v1', encoding].includes(reference.encoding)) {
      throw new Error('Invalid catalog state reference');
    }
    const chunks = [];
    for await (const chunk of bucket.openDownloadStream(reference.fileId)) chunks.push(chunk);
    const bytes = await unzip(Buffer.concat(chunks));
    if (bytes.length !== reference.bytes || digest(bytes) !== reference.digest) {
      throw new Error('Catalog state integrity check failed');
    }
    return decode ? BSON.EJSON.parse(bytes.toString('utf8')) : undefined;
  }
  const refs = data => catalogStateFields.map(key => data[key]);
  return {
    async hydrate(record) {
      const external = sameReference(record.catalogState, active?.reference)
        ? Object.fromEntries(catalogStateFields.map((key, index) => [key, active.refs[index]]).filter(([,value]) => value !== undefined))
        : record.catalogState ? await download(record.catalogState) : {};
      const payload = {...record.payload};
      for (const key of catalogStateFields) {
        // An older server can still write inline during a rolling deployment.
        if (!owns(payload, key) && owns(external, key)) payload[key] = external[key];
      }
      active = record.catalogState && !catalogStateFields.some(key => owns(record.payload, key))
        ? {reference: record.catalogState, refs: refs(payload)} : undefined;
      return payload;
    },
    async prepare(data) {
      const payload = {...data};
      const auxiliary = {};
      for (const key of catalogStateFields) {
        if (owns(data, key)) auxiliary[key] = data[key];
        delete payload[key];
      }
      const currentRefs = refs(data);
      if (active && currentRefs.every((value, index) => value === active.refs[index])) {
        return {payload, reference: active.reference, committed() {}};
      }
      if (!Object.keys(auxiliary).length) return {payload, reference: null, committed() {active = undefined;}};
      const bytes = encode(auxiliary);
      const hash = digest(bytes);
      let reference = active?.reference?.digest === hash ? active.reference : undefined;
      if (!reference) {
        const compressed = await zip(bytes);
        const upload = bucket.openUploadStream('catalog-state.json.gz', {
          metadata: {namespace, digest: hash, encoding}
        });
        await new Promise((resolve, reject) => {
          upload.once('error', reject);
          upload.once('finish', resolve);
          upload.end(compressed);
        });
        reference = {namespace, fileId: upload.id, digest: hash, bytes: bytes.length, encoding};
        // Never remove the inline copy before its external replacement is verified.
        await download(reference, false);
      }
      return {payload, reference, committed() {active = {reference, refs: currentRefs};}};
    }
  };
}
