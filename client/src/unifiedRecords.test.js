import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeCatalogRecords, normalizeWebsiteRecord} from './unifiedRecords.js';

test('catalog DTOs and website rows with identical source ids appear once with current prices', () => {
  const local = [{id:'p1', university:'University', fees:'100', legacyNote:'Keep this'}, {id:'local-offer', university:'University', fees:'90'}];
  const remote = [normalizeWebsiteRecord('programs', {_id:'p1', title:'Medicine', tuition:200, currency:'EUR', university:{name:'University'}})];
  const merged = mergeCatalogRecords(local, remote, 'programs');
  assert.equal(merged.length, 2);
  assert.equal(merged.find(row => row.id === 'p1').fees, '200');
  assert.equal(merged.find(row => row.id === 'p1').currency, 'EUR');
  assert.equal(merged.find(row => row.id === 'p1').legacyNote, 'Keep this');
  assert.equal(merged.find(row => row.id === 'local-offer').fees, '90');
  assert.equal(local[0].fees, '100');
});
test('catalog identity preserves different degrees, prices and languages and explicit links', () => {
  const linked = {id:'legacy', websiteSource:{resource:'programs',id:'remote'}, department:'Medicine'};
  const remote = ['remote','variant'].map((id,index) => normalizeWebsiteRecord('programs', {_id:id,title:'Medicine',language:index?'Turkish':'English',tuition:index?100:200}));
  const merged = mergeCatalogRecords([linked],remote,'programs');
  assert.equal(merged.length,2);
  assert.equal(merged.find(row=>row.id==='legacy').language,'English');
  assert.equal(merged.find(row=>row.id==='website:programs:variant').language,'Turkish');
  assert.equal(mergeCatalogRecords([],[],'programs').length,0);
});
