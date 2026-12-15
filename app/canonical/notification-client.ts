// Strict, minimal canonical notification projection. Never retain credentials or raw response errors.
const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const labels={
 'contribution.approved':'Contribution acceptée', 'contribution.rejected':'Contribution refusée',
 'contribution.correction_requested':'Correction de contribution demandée','contribution.published':'Contribution publiée',
 'report.approved':'Signalement accepté','report.rejected':'Signalement refusé','report.restricted':'Signalement restreint','report.published':'Signalement publié',
} as const;
export type NotificationItem=Readonly<{id:string;eventType:keyof typeof labels;occurredAt:string;state:'pending'|'processing'|'retry'|'sent'|'failed';attempts:number;lastError:'delivery_error'|'lease_expired'|null;deliveredAt:string|null}>;
export type NotificationPage=Readonly<{items:readonly NotificationItem[];nextCursor:string|null}>;
const keys=(v:unknown,expected:string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const uuid=(v:unknown):v is string=>typeof v==='string'&&id.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
function assert(value:unknown):asserts value{if(!value)throw Error('INVALID_NOTIFICATION_RESPONSE');}
export function parseNotificationPage(raw:unknown,limit:number,after:string|null):NotificationPage{
  assert(Number.isInteger(limit)&&limit>=1&&limit<=50&&(after===null||uuid(after)));
  assert(keys(raw,['items','nextCursor'])&&Array.isArray(raw.items)&&raw.items.length<=limit&&(raw.nextCursor===null||uuid(raw.nextCursor)));
  const seen=new Set<string>();const items=(raw.items as unknown[]).map(v=>{
    assert(keys(v,['id','eventType','occurredAt','state','attempts','lastError','deliveredAt'])&&uuid(v.id)&&v.id!==after&&!seen.has(v.id)&&typeof v.eventType==='string'&&Object.prototype.hasOwnProperty.call(labels,v.eventType)&&timestamp(v.occurredAt)&&typeof v.state==='string'&&['pending','processing','retry','sent','failed'].includes(v.state)&&typeof v.attempts==='number'&&Number.isInteger(v.attempts)&&v.attempts>=0&&v.attempts<=5&&(v.lastError===null||v.lastError==='delivery_error'||v.lastError==='lease_expired')&&(v.deliveredAt===null||timestamp(v.deliveredAt)));
    const received=v.deliveredAt!==null;
    assert(!(v.state==='pending'&&(v.attempts!==0||v.lastError!==null||received)||v.state!=='pending'&&v.attempts===0||v.state==='sent'&&(!received||v.lastError!==null)||v.state==='failed'&&(received||v.attempts!==5||v.lastError===null)||v.state==='retry'&&(received||v.attempts>4||v.lastError===null)));
    seen.add(v.id);return Object.freeze({id:v.id,eventType:v.eventType,occurredAt:v.occurredAt,state:v.state,attempts:v.attempts,lastError:v.lastError,deliveredAt:v.deliveredAt}) as NotificationItem;
  });
  assert(raw.nextCursor===null||items.length===limit&&raw.nextCursor===items[items.length-1]?.id);
  return Object.freeze({items:Object.freeze(items),nextCursor:raw.nextCursor});
}
export function notificationTitle(v:NotificationItem){return labels[v.eventType];}
export function notificationStatus(v:NotificationItem){if(v.deliveredAt!==null)return v.state==='sent'?'Disponible dans SportSeek':'Disponible · confirmation en cours';return {pending:'En attente',processing:'Traitement en cours',retry:'Nouvelle tentative prévue',failed:'Livraison échouée',sent:'État incohérent'}[v.state];}
export function notificationDiagnostic(v:NotificationItem){return `${v.attempts}/5 tentative${v.attempts===1?'':'s'}${v.lastError===null?'':v.lastError==='delivery_error'?' · erreur de livraison':' · réservation expirée'}`;}
