import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({api:vi.fn(),download:vi.fn(),user:{role:'admin'}}));
vi.mock('../api.js',()=>({api:mocks.api,apiDownload:mocks.download,formatMoney:(v,c)=>`${v} ${c}`}));
vi.mock('../auth.jsx',()=>({useAuth:()=>({user:mocks.user})}));
vi.mock('../components/SourceRecordActions.jsx',()=>({default:()=>null}));
import UniversitiesPage from './UniversitiesPage.jsx';
import {UnifiedSectionContext} from '../components/UnifiedSectionContext.jsx';
import CatalogNavigation from '../components/CatalogNavigation.jsx';
const makeRow=(id,title,university='University')=>({id,title,university,degree:'Bachelor',language:'English',fees:100,currency:'USD'});
let root,container;
beforeEach(()=>{vi.resetAllMocks();mocks.user={role:'admin'};globalThis.IS_REACT_ACT_ENVIRONMENT=true;container=document.createElement('div');document.body.append(container);root=createRoot(container);vi.stubGlobal('requestAnimationFrame',fn=>fn());});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
const button=text=>[...container.querySelectorAll('button')].find(node=>node.textContent.includes(text));
async function click(node){await act(async()=>node.dispatchEvent(new MouseEvent('click',{bubbles:true})));}
async function input(node,value){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});}
async function mount(programs,records={}){mocks.api.mockResolvedValue({programs,universities:[],countries:[]});await act(async()=>root.render(<UnifiedSectionContext.Provider value={{records}}><UniversitiesPage/></UnifiedSectionContext.Provider>));}
it('puts search and PDF above one merged offer list without the duplicate university directory',async()=>{
 await mount([makeRow('p1','Medicine')],{programs:{rows:[{_id:'p1',title:'Medicine',university:{name:'University'},tuition:200,language:'English'}]}});
 expect(container.querySelectorAll('.university-card')).toHaveLength(1);
 expect(container.querySelector('table')).toBeNull();
 expect(button('تصدير عرض أسعار PDF').disabled).toBe(true);
 await click(button('إضافة إلى عرض الطالب'));
 expect(button('تصدير عرض أسعار PDF').disabled).toBe(false);
 expect(container.querySelectorAll('.quote-selected')).toHaveLength(1);
 await click(button('مراجعة الاختيارات'));
 expect(container.querySelectorAll('.university-card')).toHaveLength(1);
 await click(button('مسح الاختيارات'));
 expect(container.querySelectorAll('.university-card')).toHaveLength(0);
});
it('keeps selections across filters/pages, and exports only selected offers after student validation',async()=>{
 await mount(Array.from({length:26},(_,i)=>makeRow(`p${i}`,i===25?'Medicine':'Engineering')));
 expect(container.querySelectorAll('.university-card')).toHaveLength(24);
 await click(button('إضافة إلى عرض الطالب'));
 await click(button('التالي'));
 expect(container.querySelectorAll('.university-card')).toHaveLength(2);
 await click(button('إضافة إلى عرض الطالب'));
 await input(container.querySelector('input[type="search"]'),'Medicine');
 expect(container.querySelectorAll('.university-card')).toHaveLength(1);
 await click(button('تصدير عرض أسعار PDF'));
 await click(button('تنزيل ملف PDF'));
 expect(mocks.download).not.toHaveBeenCalled();
 const student=[...container.querySelectorAll('.modal label')].find(n=>n.textContent.includes('اسم الطالب')).querySelector('input');
 await input(student,'Test Student');
 mocks.download.mockRejectedValueOnce(new Error('Export failed'));
 await click(button('تنزيل ملف PDF'));
 const payload=JSON.parse(mocks.download.mock.calls[0][1].body);
 expect(payload.items).toHaveLength(2);
 expect(payload.student.studentName).toBe('Test Student');
 expect(container.querySelector('.modal')).not.toBeNull();
 expect(button('تصدير عرض أسعار PDF').textContent).toContain('(2)');
});
it('catalog navigation respects custom module permissions',async()=>{
 mocks.user={role:'consultant',permissionMode:'custom',permissions:{modules:['universities'],actions:[]}};
 await act(async()=>root.render(<MemoryRouter initialEntries={['/universities']}><CatalogNavigation/></MemoryRouter>));
 expect([...container.querySelectorAll('a')].map(n=>n.getAttribute('href'))).toEqual(['/universities','/university-management']);
 expect(container.querySelector('[aria-current="page"]').textContent).toBe('المقارنة وعروض PDF');
});
it('downloads the selected offer and closes the export dialog on success',async()=>{
 await mount([makeRow('only','Medicine')]);
 await click(button('إضافة إلى عرض الطالب'));
 await click(button('تصدير عرض أسعار PDF'));
 const student=[...container.querySelectorAll('.modal label')].find(n=>n.textContent.includes('اسم الطالب')).querySelector('input');
 await input(student,'Student');
 URL.createObjectURL=vi.fn(()=> 'blob:quote-test');URL.revokeObjectURL=vi.fn();
 const downloadClick=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 mocks.download.mockResolvedValue(new Blob(['%PDF-fixture'],{type:'application/pdf'}));
 await click(button('تنزيل ملف PDF'));
 expect(downloadClick).toHaveBeenCalledOnce();
 expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:quote-test');
 expect(container.querySelector('.modal')).toBeNull();
 expect(JSON.parse(mocks.download.mock.calls[0][1].body).items.map(row=>row.id)).toEqual(['only']);
});
it('uses original website fields and program choices, keeping selected offers across field changes in PDF',async()=>{
 await mount([
  {...makeRow('civil-a','Civil Engineering','University A'),fieldOfStudy:'الهندسة المدنية',fees:100},
  {...makeRow('civil-b','Civil Engineering','University B'),fieldOfStudy:'الهندسة المدنية',fees:200},
  {...makeRow('psy','Psychology'),fieldOfStudy:'علم النفس'},
 ]);
 const choose=async(label,value)=>{
  const trigger=[...container.querySelectorAll('button[aria-labelledby]')].find(node=>document.getElementById(node.getAttribute('aria-labelledby'))?.textContent===label);
  await click(trigger);
  const choice=[...container.querySelectorAll('.multi-select-option')].find(node=>node.textContent===value).querySelector('input');
  await click(choice);
 };
 expect(container.textContent).not.toContain('المجال الرئيسي');
 await choose('المجال الدراسي','الهندسة المدنية');
 expect(container.querySelectorAll('.university-card')).toHaveLength(2);
 await choose('البرامج','Civil Engineering');
 await click(button('تحديد النتائج المطابقة'));
 await choose('المجال الدراسي','علم النفس');
 expect(container.querySelectorAll('.university-card')).toHaveLength(1);
 await click(button('إضافة إلى عرض الطالب'));await click(button('تصدير عرض أسعار PDF'));
 const student=[...container.querySelectorAll('.modal label')].find(n=>n.textContent.includes('اسم الطالب')).querySelector('input');await input(student,'Student');
 URL.createObjectURL=vi.fn(()=> 'blob:fields');URL.revokeObjectURL=vi.fn();vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 mocks.download.mockResolvedValue(new Blob(['%PDF-fixture'],{type:'application/pdf'}));await click(button('تنزيل ملف PDF'));
 const items=JSON.parse(mocks.download.mock.calls[0][1].body).items;
 expect(items.map(row=>row.id).sort()).toEqual(['civil-a','civil-b','psy']);expect(items.find(row=>row.id==='civil-a')).toMatchObject({fieldOfStudy:'الهندسة المدنية',tuitionFee:100});expect(items.find(row=>row.id==='civil-b')).toMatchObject({fieldOfStudy:'الهندسة المدنية',tuitionFee:200});expect(items.find(row=>row.id==='psy').fieldOfStudy).toBe('علم النفس');
});
