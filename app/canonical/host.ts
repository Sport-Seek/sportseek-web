import {canonicalOrigin,createReportClient,type Session,type Transport,type WireRequest,type WireResponse,type SubmissionController,type IntentJournal} from './report-client';
import {parseNotificationPage} from './notification-client';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const token=/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const cursor=/^[A-Za-z0-9_-]{1,512}$/;
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('INVALID_CONTRACT');return v as Record<string,unknown>;};
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(v,k));
export const canonicalId=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=n*2&&Array.from(v).length<=n;
const nullableText=(v:unknown,n:number):v is string|null=>v===null||text(v,n);
const number=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const requireValue=(ok:unknown,code='INVALID_CONTRACT')=>{if(!ok)throw Error(code);};
export const MAX_WIRE_BYTES=2_700_000;
export const MAX_JSON_BYTES=262144;
export const MAX_MEDIA_BYTES=2_000_000;
/** Strict request authority shared by browser proxy and native JS bridge. No arbitrary URL or token forwarding. */
export function routePolicy(path:string,method:string){
  requireValue(typeof path==='string'&&path.length<=2100&&!/[\\\r\n#]/.test(path),'ROUTE_REFUSED');
  const [base,query,...rest]=path.split('?');requireValue(!rest.length,'ROUTE_REFUSED');
  const U='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
  if(method==='POST'&&query===undefined&&['/v1/auth/login','/v1/auth/refresh','/v1/auth/logout','/v1/reports'].includes(base??''))return {auth:base==='/v1/auth/logout'||base==='/v1/reports',body:base!=='/v1/auth/logout',binary:false};
  if(method==='GET'&&base==='/v1/auth/session'&&query===undefined)return {auth:true,body:false,binary:false};
  if(method==='GET'&&base==='/v1/notifications/me'&&typeof query==='string'&&new RegExp(`^limit=(?:[1-9]|[1-4][0-9]|50)(?:&after=${U})?$`).test(query)&&!query.includes('\n'))return {auth:true,body:false,binary:false};
  if(method==='GET'&&new RegExp(`^/v1/spots/${U}$`).test(base??'')&&query===undefined)return {auth:false,body:false,binary:false};
  if(method==='GET'&&new RegExp(`^/v1/spots/${U}/activity/${U}/photo$`).test(base??'')&&query===undefined)return {auth:false,body:false,binary:true};
  if(method==='GET'&&new RegExp(`^/v1/spots/${U}/activity$`).test(base??'')&&typeof query==='string'&&new RegExp(`^limit=(?:[1-9]|[1-4][0-9]|50)(?:&after=${U})?$`).test(query))return {auth:false,body:false,binary:false};
  if(method==='GET'&&base==='/v1/spots/nearby'&&typeof query==='string'&&/^latitude=-?\d+(?:\.\d+)?(?:e[+-]?\d+)?&longitude=-?\d+(?:\.\d+)?(?:e[+-]?\d+)?&radiusMeters=5000&limit=20(?:&cursor=[A-Za-z0-9_-]{1,512})?$/i.test(query))return {auth:false,body:false,binary:false};
  throw Error('ROUTE_REFUSED');
}
export function validateWire(r:WireRequest,origin:string){
  requireValue(r.origin===canonicalOrigin(origin)&&r.redirect==='error'&&r.credentials==='omit'&&r.cache==='no-store','WIRE_AUTHORITY');
  const p=routePolicy(r.path,r.method);
  requireValue(p.auth?typeof r.token==='string'&&token.test(r.token):r.token===undefined,'WIRE_TOKEN');
  requireValue(p.body?typeof r.body==='string'&&r.body.length<=MAX_WIRE_BYTES:r.body===undefined,'WIRE_BODY');
  requireValue(p.binary?(r.binary===true):r.binary===undefined,'WIRE_BINARY');return p;
}
export type SpotSummary=Readonly<{id:string;name:string;latitude:number;longitude:number;distanceMeters:number}>;
export type SpotDetail=Readonly<{id:string;name:string;address:string|null;postalCode:string|null;city:string|null;sport:string|null;publicComment:string|null;water:boolean|null;lighting:boolean|null;equipment:readonly string[];equipmentMore:boolean}>;
function detail(raw:unknown,id:string):SpotDetail{
  const r=record(raw);requireValue(keys(r,['id','name','coordinates','sport','address','postalCode','city','publicComment','water','lighting','hours','equipmentInventoryComplete','equipment','equipmentFacts','signals','photos'])&&r.id===id&&text(r.name,255)&&nullableText(r.address,512)&&nullableText(r.postalCode,10)&&nullableText(r.city,50)&&nullableText(r.publicComment,1024)&&[true,false,null].includes(r.water as boolean|null)&&[true,false,null].includes(r.lighting as boolean|null));
  const coords=record(r.coordinates);requireValue(keys(coords,['latitude','longitude'])&&number(coords.latitude,-90,90)&&number(coords.longitude,-180,180));
  let sport:string|null=null;if(r.sport!==null){const s=record(r.sport);requireValue(keys(s,['id','name','slug'])&&canonicalId(s.id)&&text(s.name,255)&&text(s.slug,255));sport=s.name as string;}
  const p=record(r.equipment);requireValue(keys(p,['items','nextCursor'])&&Array.isArray(p.items)&&p.items.length<=50&&(p.nextCursor===null||typeof p.nextCursor==='string'&&cursor.test(p.nextCursor)));
  const equipment=(p.items as unknown[]).map(x=>{const e=record(x);requireValue(keys(e,['id','equipmentId','name','slug'])&&canonicalId(e.id)&&canonicalId(e.equipmentId)&&text(e.name,255)&&text(e.slug,255));return e.name as string;});
  return Object.freeze({id,name:r.name as string,address:r.address as string|null,postalCode:r.postalCode as string|null,city:r.city as string|null,sport,publicComment:r.publicComment as string|null,water:r.water as boolean|null,lighting:r.lighting as boolean|null,equipment:Object.freeze(equipment),equipmentMore:p.nextCursor!==null||r.equipmentInventoryComplete!==true});
}
export type AuthState=Readonly<{phase:'visitor'|'connecting'|'connected'|'expired'|'logout-uncertain'|'error';session:Session|null;message:string}>;
const authState=(phase:AuthState['phase']='visitor',session:Session|null=null,message=''):AuthState=>Object.freeze({phase,session,message});
/** Canonical host, never reads or writes a legacy token. Session and controllers live outside views. */
export function createCanonicalHost(options:{origin:string;transport:Transport;newUuid:()=>string;journal:IntentJournal}){
  const origin=canonicalOrigin(options.origin);const transport:Transport=async r=>{validateWire(r,origin);return options.transport(r);};const client=createReportClient({origin,transport,newUuid:options.newUuid,journal:options.journal});
  let state=authState(),refreshToken:string|null=null,logoutToken:string|null=null,inFlight=false;const listeners=new Set<()=>void>();const intents=new Map<string,Promise<SubmissionController>>();
  function update(s:AuthState){state=s;for(const f of listeners){try{f();}catch{/* observer only */}}}
  const call=(path:string,method:'GET'|'POST',accessToken?:string,body?:string)=>transport(Object.freeze({origin,path,method,redirect:'error',credentials:'omit',cache:'no-store',...(accessToken?{token:accessToken}:{}),...(body===undefined?{}:{body})}));
  async function establish(r:WireResponse,expectedOwner?:string){
    requireValue(r.status===200,'SESSION_REFUSED');const t=record(r.body);requireValue(keys(t,['accessToken','refreshToken','accessExpiresAt','refreshExpiresAt','absoluteExpiresAt'])&&typeof t.accessToken==='string'&&token.test(t.accessToken)&&typeof t.refreshToken==='string'&&token.test(t.refreshToken)&&t.accessToken!==t.refreshToken,'INVALID_SESSION');
    const dates=[t.accessExpiresAt,t.refreshExpiresAt,t.absoluteExpiresAt];requireValue(dates.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString()===d),'INVALID_SESSION');requireValue((dates[0] as string)<=(dates[2] as string)&&(dates[1] as string)<=(dates[2] as string),'INVALID_SESSION');
    const access=t.accessToken as string;const verified=await call('/v1/auth/session','GET',access);const identity=record(verified.body);requireValue(verified.status===200&&keys(identity,['accountId'])&&canonicalId(identity.accountId)&&(!expectedOwner||identity.accountId===expectedOwner),'SESSION_UNPROVEN');
    refreshToken=t.refreshToken as string;logoutToken=null;update(authState('connected',Object.freeze({origin,accountId:identity.accountId as string,accessToken:access})));
  }
  async function login(identifier:string,password:string){
    if(inFlight||state.session||logoutToken)return;requireValue(text(identifier,320)&&typeof password==='string'&&password.length>=1&&password.length<=256,'INVALID_LOGIN');inFlight=true;update(authState('connecting'));
    try{const r=await call('/v1/auth/login','POST',undefined,JSON.stringify({identifier,password}));await establish(r);}catch{refreshToken=null;update(authState('error',null,'Connexion refusée ou indisponible.'));}finally{inFlight=false;}
  }
  async function renew(){
    if(inFlight||!state.session||!refreshToken)return;inFlight=true;const owner=state.session.accountId,old=refreshToken;refreshToken=null;update(authState('connecting'));
    try{await establish(await call('/v1/auth/refresh','POST',undefined,JSON.stringify({refreshToken:old})),owner);}catch{update(authState('expired',null,'Renouvellement non confirmé. Reconnectez-vous au même compte.'));}finally{inFlight=false;}
  }
  async function logout(){
    if(inFlight)return;const access=logoutToken??state.session?.accessToken;if(!access){update(authState());return;}inFlight=true;logoutToken=access;refreshToken=null;update(authState('connecting'));
    try{const r=await call('/v1/auth/logout','POST',access);requireValue(r.status===204,'LOGOUT_UNPROVEN');logoutToken=null;update(authState());}catch{update(authState('logout-uncertain',null,'Déconnexion locale. Révocation serveur non confirmée. Réessayez.'));}finally{inFlight=false;}
  }
  function abandonUnconfirmedLogout(){if(!inFlight&&state.phase==='logout-uncertain'){logoutToken=null;update(authState('visitor',null,'Déconnexion locale uniquement. Révocation serveur non confirmée.'));}}
  async function intent(id:string){requireValue(canonicalId(id),'INVALID_SPOT');const session=state.session;if(!session)return null;const k=`${session.accountId}:${id}`;let c=intents.get(k);if(!c){c=client.restoreSubmission(id,session.accountId,session);intents.set(k,c);void c.catch(()=>{if(intents.get(k)===c)intents.delete(k);});}const ctl=await c;return state.session?.accountId===session.accountId?ctl:null;}
  async function getDetail(id:string){requireValue(canonicalId(id),'INVALID_SPOT');const r=await call(`/v1/spots/${id}`,'GET');if(r.status===404)return null;requireValue(r.status===200,'DETAIL_UNAVAILABLE');return detail(r.body,id);}
  async function nearby(latitude:number,longitude:number,after:string|null=null){requireValue(number(latitude,-90,90)&&number(longitude,-180,180)&&(after===null||cursor.test(after)),'INVALID_LOCATION');const r=await call(`/v1/spots/nearby?latitude=${latitude}&longitude=${longitude}&radiusMeters=5000&limit=20${after?'&cursor='+after:''}`,'GET');requireValue(r.status===200,'SEARCH_UNAVAILABLE');const body=record(r.body);requireValue(keys(body,['spots','nextCursor'])&&Array.isArray(body.spots)&&body.spots.length<=20&&(body.nextCursor===null||typeof body.nextCursor==='string'&&cursor.test(body.nextCursor)));
    const seen=new Set<string>();const items=(body.spots as unknown[]).map(x=>{const s=record(x),c=record(s.coordinates);requireValue(keys(s,['id','name','coordinates','distanceMeters'])&&keys(c,['latitude','longitude'])&&canonicalId(s.id)&&!seen.has(s.id as string)&&text(s.name,255)&&number(c.latitude,-90,90)&&number(c.longitude,-180,180)&&number(s.distanceMeters,0,5000));seen.add(s.id as string);return Object.freeze({id:s.id as string,name:s.name as string,latitude:c.latitude as number,longitude:c.longitude as number,distanceMeters:s.distanceMeters as number});});return Object.freeze({items:Object.freeze(items),nextCursor:body.nextCursor as string|null});}
  async function notifications(after:string|null=null){const session=state.session;requireValue(session&&(after===null||canonicalId(after)),'SESSION_REQUIRED');if(!session)throw Error('SESSION_REQUIRED');const r=await call('/v1/notifications/me?limit=20'+(after?'&after='+after:''),'GET',session.accessToken);requireValue(state.session===session&&r.status===200,'NOTIFICATIONS_UNAVAILABLE');return parseNotificationPage(r.body,20,after);}
  return Object.freeze({origin,client,getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},login,renew,logout,abandonUnconfirmedLogout,intent,getDetail,nearby,notifications});
}
export type CanonicalHost=ReturnType<typeof createCanonicalHost>;
