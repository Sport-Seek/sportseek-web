import {useEffect,useRef,useState} from 'react';
import type {CanonicalHost} from './host';
import type {Session} from './report-client';
import type {NotificationItem} from './notification-client';
type View=Readonly<{session:Session;phase:'idle'|'loading'|'ready'|'error';items:readonly NotificationItem[];nextCursor:string|null}>;
const blank=(session:Session):View=>({session,phase:'idle',items:[],nextCursor:null});
// No persistence, no cross-session reuse, no implicit retries, bounded in-memory pages.
export function useNotificationCentre(host:CanonicalHost,session:Session){
  const [view,setView]=useState<View>(()=>blank(session));const generation=useRef(0);const flight=useRef(false);
  useEffect(()=>()=>{generation.current++;flight.current=false;},[host,session]);
  const safe=view.session===session?view:blank(session);
  function clear(){generation.current++;flight.current=false;setView(blank(session));}
  async function load(append=false){
    if(flight.current||host.getSnapshot().session!==session)return;
    if(append&&(!safe.nextCursor||safe.items.length>=200))return;
    const cursor=append?safe.nextCursor:null,epoch=++generation.current;flight.current=true;
    setView({session,phase:'loading',items:append?safe.items:[],nextCursor:null});
    try{const p=await host.notifications(cursor);if(epoch!==generation.current||host.getSnapshot().session!==session)return;
      const previous=append?safe.items:[];if(p.items.some(v=>previous.some(x=>x.id===v.id)))throw Error('NOTIFICATION_PAGE_OVERLAP');
      const items=[...previous,...p.items];setView({session,phase:'ready',items,nextCursor:items.length>=200?null:p.nextCursor});
    }catch{if(epoch===generation.current&&host.getSnapshot().session===session)setView({session,phase:'error',items:[],nextCursor:null});}
    finally{if(epoch===generation.current)flight.current=false;}
  }
  return {view:safe,load,clear};
}
