'use client';
import {useState} from 'react';
import type {CanonicalHost} from './host';
import type {Session} from './report-client';
import {useNotificationCentre} from './use-notification-centre';
import {notificationTitle,notificationStatus,notificationDiagnostic} from './notification-client';
export default function NotificationCentre({host,session}:{host:CanonicalHost;session:Session}){
  const [open,setOpen]=useState(false);const {view,load,clear}=useNotificationCentre(host,session);
  const button='rounded-lg border px-3 py-2 font-semibold disabled:opacity-50';
  return <section className="space-y-2 rounded-xl border p-3" aria-label="Centre de notifications"><button className={button} aria-expanded={open} onClick={()=>{if(open){clear();setOpen(false);}else{setOpen(true);void load();}}}>{open?'Fermer mes notifications':'Mes notifications'}</button>{open&&<><h2 className="font-bold">Mes notifications</h2><p className="text-sm">Historique interne SportSeek. Aucun push externe.</p><button className={button} disabled={view.phase==='loading'} onClick={()=>void load()}>Actualiser les notifications</button><p role="status">{view.phase==='loading'?'Chargement des notifications…':view.phase==='error'?'Notifications indisponibles. Vérifiez votre session puis réessayez.':view.phase==='ready'&&!view.items.length?'Aucune notification.':''}</p>{view.items.map(v=><article className="rounded-md border p-2" key={v.id}><h3 className="font-semibold">{notificationTitle(v)}</h3><time dateTime={v.occurredAt}>{new Date(v.occurredAt).toLocaleString('fr-FR')}</time><p>{notificationStatus(v)}</p><p className="text-xs">{notificationDiagnostic(v)}</p></article>)}{view.nextCursor&&<button className={button} disabled={view.phase==='loading'} onClick={()=>void load(true)}>Notifications suivantes</button>}{view.items.length>=200&&<p>Limite de consultation atteinte. Actualisez pour repartir des plus récentes.</p>}</>}</section>;
}
