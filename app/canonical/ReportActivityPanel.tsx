"use client";
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import Image from 'next/image';
import type {ChangeEvent} from 'react';
import {validMessage,validatePhotoBase64,type ReportClient,type Session,type SubmissionController,type SubmissionState} from './report-client';

type Props={spotId:string;client:ReportClient;session:Session|null;intent:SubmissionController|null;intentPending?:boolean;intentError?:boolean;onIntentRetry?:()=>void;onSignIn:()=>void};
// Browser-only preparation; server remains the authority for actual format, dimensions and contents.
async function encodeWebp(file:File):Promise<string>{
  if(file.size<1||file.size>20*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('INVALID_PHOTO');
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  try{
    const scale=Math.min(1,1600/bitmap.width,1600/bitmap.height);
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(bitmap.width*scale));canvas.height=Math.max(1,Math.floor(bitmap.height*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('PHOTO_UNAVAILABLE');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for(const quality of [.85,.65]){
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',quality));
      if(!blob||blob.type!=='image/webp'||blob.size>2_000_000)continue;
      const result=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('PHOTO_UNAVAILABLE'));reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(Error('PHOTO_UNAVAILABLE'));reader.readAsDataURL(blob);});
      const prefix='data:image/webp;base64,';if(!result.startsWith(prefix))throw Error('INVALID_PHOTO');return validatePhotoBase64(result.slice(prefix.length));
    }
    throw Error('PHOTO_UNAVAILABLE');
  }finally{bitmap.close();}
}
const button='rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-semibold disabled:opacity-50';
const messages:Record<SubmissionState['phase'],string>={idle:'',ready:'Signalement prêt à envoyer.',sending:'Envoi en cours…','session-required':'Reconnectez-vous au même compte pour reprendre.','invalid':'Message ou photo refusé par le serveur.','spot-unavailable':'Ce spot n’est plus disponible.',quota:'Limite de signalements atteinte. Vous pouvez reprendre la même intention plus tard.',conflict:'Intention en conflit. Aucun nouvel envoi ne sera créé. Rechargez la page ou relancez l’application pour retrouver son état.',uncertain:'Résultat incertain. Reprendre le même envoi, sans modifier son contenu.',accepted:'Signalement reçu, en attente de modération. Il n’est pas encore publié.'};
function Form({intent,session}:{intent:SubmissionController;session:Session}){
  const state=useSyncExternalStore(intent.subscribe,intent.getSnapshot,intent.getSnapshot);
  const [message,setMessage]=useState(''),[photo,setPhoto]=useState<string|null>(null),[rights,setRights]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const epoch=useRef(0);const selecting=useRef(false);const sending=useRef(false);
  useEffect(()=>()=>{epoch.current++;},[]);
  async function pick(event:ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0];event.target.value='';if(!file||selecting.current||state.phase!=='idle')return;const current=++epoch.current;selecting.current=true;setBusy(true);setError('');try{const encoded=await encodeWebp(file);if(current===epoch.current){setPhoto(encoded);setRights(false);}}catch{if(current===epoch.current)setError('Photo non disponible ou non compatible.');}finally{selecting.current=false;if(current===epoch.current)setBusy(false);}}
  async function submit(){if(sending.current||selecting.current)return;const current=epoch.current;sending.current=true;setError('');try{if(intent.getSnapshot().phase==='idle'){if(!validMessage(message)||(photo&&!rights))throw Error('INVALID_DRAFT');intent.begin({message,...(photo?{photo:{mediaType:'image/webp',rightsDeclared:true,photoBase64:photo}}:{})},session);}await intent.submit(session);}catch{if(current===epoch.current)setError('Impossible de préparer ou reprendre ce signalement.');}finally{sending.current=false;}}
  async function clear(accepted:boolean){try{if(accepted)await intent.newReport(session);else intent.discard(session);epoch.current++;setMessage('');setPhoto(null);setRights(false);setError('');}catch{setError('Cette intention ne peut pas être effacée.');}}
  const editing=state.phase==='idle',accepted=state.phase==='accepted',sendingNow=state.phase==='sending';
  return <section className="space-y-3" aria-label="Signaler une dégradation">
    <h3 className="font-bold">Signaler une dégradation</h3>
    {editing&&<><label className="block text-sm">Message<textarea className="mt-1 w-full rounded-lg border p-2" value={message} maxLength={2048} onChange={e=>setMessage(e.target.value)} disabled={busy} /></label><p className="text-xs">{Array.from(message).length}/1024 caractères. Photo facultative.</p>
      <label className="block text-sm">Ajouter une photo<input type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm" disabled={busy} onChange={pick}/></label>
      {photo&&<><p>Photo sélectionnée.</p><button className={button} type="button" disabled={busy} onClick={()=>{epoch.current++;setPhoto(null);setRights(false);}}>Retirer la photo</button><label className="flex gap-2 text-sm"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> Je dispose des droits sur cette photo.</label></>}
    </>}
    <p role="status" aria-live="polite">{messages[state.phase]}</p>{error&&<p role="alert">{error}</p>}
    {accepted?<button type="button" className={button} onClick={()=>void clear(true)}>Nouveau signalement</button>:<button type="button" className={button} disabled={sendingNow||busy||(editing&&(!validMessage(message)||(!!photo&&!rights)))} onClick={submit}>{editing?'Envoyer le signalement':'Reprendre le même envoi'}</button>}
    {!editing&&!accepted&&!sendingNow&&!state.mayHaveEffect&&<button type="button" className={button} onClick={()=>void clear(false)}>Annuler l’intention refusée</button>}
  </section>;
}
function ActivityPhoto({client,spotId,entryId}:{client:ReportClient;spotId:string;entryId:string}){
  const [uri,setUri]=useState<string|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(false);const epoch=useRef(0);const inFlight=useRef(false);
  useEffect(()=>()=>{epoch.current++;},[]);
  async function show(){if(inFlight.current)return;const current=++epoch.current;inFlight.current=true;setLoading(true);setError(false);setUri(null);try{const next=await client.photo(spotId,entryId);if(current===epoch.current)setUri(next);}catch{if(current===epoch.current)setError(true);}finally{inFlight.current=false;if(current===epoch.current)setLoading(false);}}
  return <div>{uri?<><Image src={uri} alt="Photo du signalement" width={320} height={180} unoptimized className="h-48 w-auto max-w-full rounded-lg object-contain" onError={()=>{setUri(null);setError(true);}}/><button className={button} onClick={()=>setUri(null)}>Masquer la photo</button></>:<button type="button" className={button} disabled={loading} onClick={show}>{loading?'Chargement…':error?'Réessayer la photo':'Afficher la photo'}</button>}{error&&<p role="status">Photo indisponible.</p>}</div>;
}
/** Host integration must provide canonical identity, spot, transport and a retained intent per account/spot. */
export default function ReportActivityPanel({spotId,client,session,intent,onSignIn,intentPending,intentError,onIntentRetry}:Props){
  const feed=useMemo(()=>client.feed(spotId),[client,spotId]);const data=useSyncExternalStore(feed.subscribe,feed.getSnapshot,feed.getSnapshot);
  useEffect(()=>{void feed.load();return()=>feed.reset();},[feed]);
  const valid=!!session&&!!intent&&session.origin===client.origin&&intent.origin===client.origin&&intent.spotId===spotId&&session.accountId===intent.owner;
  return <section className="space-y-4 rounded-xl border border-[var(--color-border)] p-4" aria-label="Activité du spot">
    <h2 className="font-display text-lg font-bold">Activité du spot</h2>
    <button className={button} type="button" disabled={data.phase==='loading'} onClick={()=>void feed.load()}>Actualiser le fil</button>
    {data.phase==='loading'&&<p role="status">Chargement…</p>}
    {(data.phase==='error'||data.phase==='restart-required'||data.phase==='not-found')&&<p role="status">{data.phase==='restart-required'?'Le fil a changé. Actualisez-le.':data.phase==='not-found'?'Ce spot n’est plus public.':'Le fil est indisponible.'}</p>}
    {data.phase==='ready'&&!data.items.length&&<p>Aucune activité publiée.</p>}
    {data.phase==='ready'&&data.items.map(entry=><article className="space-y-2 border-b pb-3" key={entry.id}><time dateTime={entry.publishedAt}>{new Date(entry.publishedAt).toLocaleString('fr-FR')}</time><p className="break-words">{entry.message}</p>{entry.hasPhoto&&<ActivityPhoto key={`${spotId}:${entry.id}`} client={client} spotId={spotId} entryId={entry.id}/>}</article>)}
    {data.phase==='ready'&&data.nextCursor&&<button className={button} type="button" onClick={()=>void feed.load(true)}>Afficher la suite</button>}
    {valid&&session&&intent?<Form key={`${intent.owner}:${spotId}`} intent={intent} session={session}/>:intentPending?<div role="status">{intentError?<><p>Reprise locale indisponible. Aucun envoi autorisé.</p><button className={button} onClick={onIntentRetry}>Réessayer</button></>:"Récupération de l’intention…"}</div>:<button type="button" className={button} onClick={onSignIn}>Se connecter pour signaler</button>}
  </section>;
}
