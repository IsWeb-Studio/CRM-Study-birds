import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import StudentWorkspace from './StudentWorkspace.jsx';
import { api } from '../api.js';
vi.mock('../api.js',()=>({api:vi.fn(),formatDate:String}));
let root,host;
afterEach(()=>{if(root)act(()=>root.unmount());host?.remove();vi.resetAllMocks();});
async function render(){globalThis.IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<StudentWorkspace student={{id:'student'}}/>));}
const view={notes:'',consultantId:'advisor',studentWebsiteLinked:true,consultants:[{id:'advisor',name:'Advisor',websiteLinked:false}],tasks:[]};
it('shows missing advisor link and keeps failed-save error next to the save form',async()=>{
 vi.mocked(api).mockResolvedValueOnce(view).mockRejectedValueOnce(new Error('Link the advisor account first'));
 await render();expect(host.textContent).toContain('المستشار المختار غير مرتبط');
 await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 const notice=host.querySelector('[role="alert"]');expect(notice.textContent).toBe('Link the advisor account first');
 expect(notice.compareDocumentPosition(host.querySelector('form')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(host.textContent).not.toContain('تم حفظ المتابعة وتحديث');
});
it('shows saving feedback until the request resolves, then confirms success',async()=>{
 let done;vi.mocked(api).mockResolvedValueOnce({...view,consultants:[{id:'advisor',name:'Advisor',websiteLinked:true}]}).mockImplementationOnce(()=>new Promise(resolve=>{done=resolve;}));
 await render();await act(async()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 expect(host.querySelector('button').disabled).toBe(true);expect(host.textContent).toContain('جاري حفظ المتابعة');
 await act(async()=>done({}));expect(host.textContent).toContain('تم حفظ المتابعة وتحديث المستشار');
 expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({notes:'',consultantId:'advisor'});
});
