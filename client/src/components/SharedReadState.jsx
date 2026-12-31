import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {api} from '../api.js';
import {useAuth} from '../auth.jsx';
import {Button,Modal} from './UI.jsx';
import {websiteSections} from '../websiteSections.js';
import {useSearchParams} from 'react-router-dom';
import {confirmedReadCounters} from '../readCounters.js';
const empty={resources:{},states:{},checkedAt:'',observe:async()=>({}),mark:async()=>{},markMany:async()=>{},markAll:async()=>{},refresh:()=>{}};
const Context=createContext(empty);
export const useSharedRead=()=>useContext(Context);
export function SharedReadProvider({children}){
 const {user}=useAuth();const [summary,setSummary]=useState({resources:{}}),[states,setStates]=useState({});const active=useRef(true),generation=useRef(0),sequence=useRef(0),queue=useRef(new Map()),timer=useRef(null);
 const pendingMarks=useRef(new Map()),confirmed=useRef(new Set()),batchEpoch=useRef(new Map());
 const refresh=useCallback(async()=>{const current=generation.current,request=++sequence.current;try{const data=await api('/api/read-state');if(active.current && current===generation.current && request===sequence.current)setSummary(old=>({...data,resources:{...Object.fromEntries(Object.entries(old.resources || {}).filter(([key])=>data.errors?.[key] || data.errors?.website && !key.startsWith('crm:'))),...data.resources}}));}catch(error){if(active.current && current===generation.current && request===sequence.current)setSummary(old=>({...old,unavailable:true}));}},[user?.id]);
 useEffect(()=>{active.current=true;generation.current++;confirmed.current.clear();setStates({});setSummary({resources:{}});void refresh();const update=event=>{if(event?.detail?.resources){sequence.current++;setSummary(old=>({...old,resources:{...old.resources,...event.detail.resources}}));}if(!document.hidden)void refresh();};const interval=setInterval(update,15000);window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);window.addEventListener('shared-read-changed',update);return()=>{active.current=false;generation.current++;clearInterval(interval);clearTimeout(timer.current);for(const job of queue.current.values())for(const callback of job.waiters)callback.reject(new Error('Session changed'));queue.current.clear();window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);window.removeEventListener('shared-read-changed',update);};},[refresh]);
 const observe=useCallback((resource,ids)=>new Promise((resolve,reject)=>{
  if(!active.current || !ids.length){resolve({});return;}
  if(!queue.current.has(resource))queue.current.set(resource,{ids:new Set(),waiters:[]});const job=queue.current.get(resource);ids.forEach(id=>job.ids.add(id));job.waiters.push({resolve,reject});
  if(timer.current)return;
  timer.current=setTimeout(async()=>{timer.current=null;const jobs=[...queue.current];queue.current.clear();const current=generation.current;
   for(const [key,work] of jobs){try{const result={};const ids=[...work.ids];for(let offset=0;offset<ids.length;offset+=100)Object.assign(result,await api(`/api/read-state/${key}/states`,{method:'POST',body:JSON.stringify({ids:ids.slice(offset,offset+100)})}));if(active.current && current===generation.current){setStates(old=>({...old,...Object.fromEntries(Object.entries(result).map(([id,value])=>[key+':'+id,value]))}));work.waiters.forEach(w=>w.resolve(result));}else work.waiters.forEach(w=>w.reject(new Error('Session changed')));}catch(error){work.waiters.forEach(w=>w.reject(error));}}
  },0);
 }),[]);
 const mark=useCallback(snapshot=>{
  if(!snapshot?.unread)return Promise.resolve(snapshot);
  const current=generation.current,key=JSON.stringify([current,snapshot.resource,snapshot.id,snapshot.version]),epoch=batchEpoch.current.get(snapshot.resource) || 0;
  if(confirmed.current.has(key))return Promise.resolve({...snapshot,unread:false});
  if(pendingMarks.current.has(key))return pendingMarks.current.get(key);
  const request=(async()=>{
   const saved=await api(`/api/read-state/${snapshot.resource}/${snapshot.id}/read`,{method:'POST',body:JSON.stringify({version:snapshot.version})});
   if(active.current && current===generation.current){sequence.current++;const first=!confirmed.current.has(key);confirmed.current.add(key);setStates(old=>({...old,[snapshot.resource+':'+snapshot.id]:saved}));if(first && epoch===(batchEpoch.current.get(snapshot.resource) || 0))setSummary(old=>confirmedReadCounters(old,[snapshot]));window.dispatchEvent(new Event('shared-read-changed'));}
   return saved;
  })().finally(()=>pendingMarks.current.delete(key));
  pendingMarks.current.set(key,request);return request;
 },[]);
 const markMany=useCallback(async(resource,items)=>{
  const current=generation.current,result=await api(`/api/read-state/${resource}/read`,{method:'POST',body:JSON.stringify({items})});
  if(active.current && current===generation.current){sequence.current++;batchEpoch.current.set(resource,(batchEpoch.current.get(resource) || 0)+1);for(const state of Object.values(result.states || {}))confirmed.current.add(JSON.stringify([current,resource,state.id,state.version]));setStates(old=>({...old,...Object.fromEntries(Object.entries(result.states || {}).map(([id,state])=>[resource+':'+id,state]))}));setSummary(old=>confirmedReadCounters(old,[],result.resources));window.dispatchEvent(new Event('shared-read-changed'));}
  return result;
 },[]);
 const markAll=useCallback(async resource=>{
  const current=generation.current,result=await api(`/api/read-state/${resource}/read-all`,{method:'POST',body:'{}'});
  if(active.current && current===generation.current){sequence.current++;batchEpoch.current.set(resource,(batchEpoch.current.get(resource) || 0)+1);setStates(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!key.startsWith(resource+':'))));setSummary(old=>confirmedReadCounters(old,[],result.resources));window.dispatchEvent(new Event('shared-read-changed'));}
  return result;
 },[]);
 return <Context.Provider value={{...summary,states,observe,mark,markMany,markAll,refresh}}>{children}</Context.Provider>;
}
export function ReadCount({resources}){const state=useSharedRead();const groups={};for(const key of resources || []){const item=state.resources[key];if(item)groups[item.canonical]=Math.max(groups[item.canonical] || 0,item.unread);}const count=Object.values(groups).reduce((a,b)=>a+b,0);return count>0?<span className="shared-read-count" title="غير مقروء — القراءة مشتركة بين الموظفين" aria-label={`${count} غير مقروء`}>{count>999?'999+':count}</span>:null;}
const nativeModules={students:['students'],admissions:['applications'],finance:['invoices','payments'],consultancy:['leads'],hr:['employees'],inbox:['conversations','mail'],tasks:['tasks'],reminders:['reminders'],calls:['calls'],scripts:['scripts'],leave:['leave']};
const moduleResources=module=>[...(module==='countries'?['countries']:websiteSections[module] || []),...(module==='inbox'?['messaging']:[]),...(nativeModules[module] || []).map(key=>'crm:'+key)];
export function ModuleReadCount({module}){return <ReadCount resources={moduleResources(module)}/>;}
export function ModuleUnreadButton({module,onClick}){const read=useSharedRead(),groups={};for(const key of moduleResources(module)){const item=read.resources[key];if(item)groups[item.canonical]=Math.max(groups[item.canonical] || 0,item.unread);}const count=Object.values(groups).reduce((a,b)=>a+b,0);return count>0?<button type="button" className="shared-read-count sidebar-unread-button" onClick={onClick} aria-label={`عرض ${count} عنصر غير مقروء`}>{count>999?'999+':count}</button>:null;}
function identity(record,resource,id){const source=record?.websiteSource;return source?.id || source?.record?._id?{resource:source.resource,id:source.id || source.record._id}:{resource,id:id || record?.suspensionId || record?._id || record?.id};}
export function RecordUnread({record,resource,id}){
 const read=useSharedRead(),key=identity(record,resource,id);const value=read.states[key.resource+':'+key.id] || record?.__read;
 useEffect(()=>{if(key.id && key.resource && key.resource!=='employeeStats')read.observe(key.resource,[key.id]).catch(()=>{});},[key.resource,key.id,read.checkedAt,record?.updatedAt]);
 return value?.unread?<span className="shared-read-count" title="لم يفتح هذا الإصدار أي موظف بعد">{value.readAt?'تحديث جديد':'جديد'}</span>:null;
}
export function ReadRecord({record,resource,id}){
 const read=useSharedRead(),key=identity(record,resource,id);const [error,setError]=useState(''),marker=useRef(null);
 useEffect(()=>{let active=true,visible=false,timer;const mark=async()=>{if(document.hidden || !visible || !key.id || !key.resource || key.resource==='employeeStats')return;try{const states=await read.observe(key.resource,[key.id]);if(active)await read.mark(record?.__read || states[key.id]);if(active)setError('');}catch(error){if(active)setError(error.message);}};const schedule=()=>{clearTimeout(timer);if(visible && !document.hidden)timer=setTimeout(mark,600);};let observer;if(typeof IntersectionObserver==='function'){observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;schedule();},{threshold:0});if(marker.current)observer.observe(marker.current);}else{visible=true;schedule();}window.addEventListener('focus',schedule);document.addEventListener('visibilitychange',schedule);return()=>{active=false;clearTimeout(timer);observer?.disconnect();window.removeEventListener('focus',schedule);document.removeEventListener('visibilitychange',schedule);};},[key.resource,key.id,record?.updatedAt]);
 return <><span ref={marker} aria-hidden="true" style={{display:'block',width:1,height:1}}/>{error && <p className="website-hint" role="status">تعذر تحديث علامة القراءة: {error}</p>}</>;
}

export function NativeUnreadPanel({module}){
 const read=useSharedRead(),[params,setParams]=useSearchParams(),[open,setOpen]=useState(false),[resource,setResource]=useState(''),[items,setItems]=useState([]),[detail,setDetail]=useState(null),[error,setError]=useState(''),[selected,setSelected]=useState([]),[busy,setBusy]=useState(false);const request=useRef(0);
 const keys=moduleResources(module).filter(key=>read.resources[key]?.unread>0);
 async function load(key){const stamp=++request.current;setResource(key);setDetail(null);setSelected([]);setError('');try{const data=await api(`/api/read-state/${key}/unread`);if(stamp===request.current)setItems(data.items.map(item=>({...item,id:item.id || item._id})));}catch(error){if(stamp===request.current)setError(error.message);}}
 useEffect(()=>{request.current++;setDetail(null);setItems([]);setSelected([]);setResource('');setOpen(false);},[module]);
 useEffect(()=>{if(params.get('unread')==='1' && (!open || !resource)){setOpen(true);const preferred=params.get('readResource'),key=keys.includes(preferred)?preferred:keys[0];if(key)void load(key);}},[module,params.get('unread'),params.get('readResource'),keys[0],open,resource]);
 function close(){setOpen(false);if(params.has('unread')){const next=new URLSearchParams(params);next.delete('unread');next.delete('readResource');setParams(next,{replace:true});}}
 async function acknowledge(all){if(!resource)return;const stamp=request.current;setBusy(true);setError('');try{const result=all?await read.markAll(resource):await read.markMany(resource,items.filter(item=>selected.includes(item.id)).map(({id,version})=>({id,version})));if(stamp!==request.current)return;await load(resource);if(result.conflicts?.length && request.current===stamp+1)setError('بعض العناصر اتحدّثت أثناء القراءة؛ افتحها مجددًا.');}catch(error){if(stamp===request.current)setError(error.message);}finally{setBusy(false);}}
 async function show(id){setError('');try{const data=await api(`/api/read-state/${resource}/${id}/detail`);setDetail(data);}catch(error){setError(error.message);}}
 const labels={name:'الاسم',title:'العنوان',email:'الإيميل',phone:'الهاتف',nationality:'الجنسية',notes:'ملاحظات',status:'الحالة',university:'الجامعة',program:'البرنامج',country:'الدولة',intake:'الفصل الدراسي',amount:'المبلغ',total:'الإجمالي',paid:'المدفوع',currency:'العملة',description:'التفاصيل',dueDate:'الموعد',number:'الرقم',subject:'الموضوع',message:'الرسالة',text:'النص',content:'المحتوى',createdAt:'تاريخ الإنشاء',updatedAt:'آخر تحديث'};
 const resourceLabels={students:'الطلاب',applications:'الطلبات',invoices:'الفواتير',financials:'الفواتير',paymentProofs:'إثباتات الدفع',payments:'سندات الدفع',leads:'العملاء المحتملون',tasks:'المهام',reminders:'التذكيرات',calls:'المكالمات',scripts:'الاسكريبتات',employees:'الموظفون',conversations:'المحادثات',messaging:'رسائل الموقع',mail:'البريد',leave:'الإجازات',support:'الدعم',services:'الخدمات',housing:'السكن',arrival:'الوصول',consultations:'الاستشارات',scholarships:'المنح',agencies:'طلبات الوكالة',verification:'التحقق',payouts:'السحوبات',events:'الفعاليات',parents:'أولياء الأمور'};
 return <>
  {keys.length>0 && <Button variant="secondary" onClick={()=>{setOpen(true);void load(keys[0]);}}>عناصر غير مقروءة <ReadCount resources={keys}/></Button>}
  <Modal open={open} onClose={close} title="العناصر غير المقروءة — قراءة مشتركة" size="lg">
   <p className="website-hint">فتح تفاصيل العنصر يزيل علامة غير المقروء للجميع، دون تغيير حالة المعالجة.</p>
   <div className="table-actions">{keys.map(key=><Button key={key} variant="secondary" disabled={busy} onClick={()=>load(key)}>{resourceLabels[key.replace(/^crm:/,'')] || 'عناصر القسم'} <ReadCount resources={[key]}/></Button>)}</div>
   {error && <p role="alert">{error}</p>}
   {detail?<><ReadRecord resource={resource} record={{...detail.record,__read:detail.state}}/><dl className="website-details">{Object.entries(detail.record).filter(([key])=>!['_id','__v'].includes(key)).map(([key,value])=><div key={key}><dt>{labels[key] || key}</dt><dd>{typeof value==='object'?JSON.stringify(value):String(value)}</dd></div>)}</dl><Button variant="secondary" onClick={()=>load(resource)}>رجوع للقائمة</Button></>:<>
    {resource && <div className="table-actions"><Button disabled={busy || !selected.length} onClick={()=>acknowledge(false)}>تعليم المحدد كمقروء ({selected.length})</Button><Button variant="secondary" disabled={busy || !read.resources[resource]?.unread} onClick={()=>acknowledge(true)}>تعليم الكل كمقروء</Button></div>}
    {items.map(item=><div className="student-card-row" key={item.id}><label><input type="checkbox" checked={selected.includes(item.id)} disabled={busy} aria-label={`تحديد ${item.title}`} onChange={event=>setSelected(old=>event.target.checked?[...old,item.id]:old.filter(id=>id!==item.id))}/><span>{item.title}</span></label><Button disabled={busy} onClick={()=>show(item.id)}>عرض التفاصيل</Button></div>)}
    {!items.length && <p role="status">لا توجد عناصر غير مقروءة في القائمة الحالية.</p>}
   </>}
  </Modal>
 </>;
}
