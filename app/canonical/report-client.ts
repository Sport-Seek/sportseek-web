/** Consumer of the canonical SportSeek V1 contracts. No dependency on legacy auth, storage or HTTP interceptors. */
export type Session = Readonly<{ origin: string; accountId: string; accessToken: string }>;
export type WireRequest = Readonly<{ origin: string; path: string; method: 'GET' | 'POST'; token?: string; body?: string; binary?: true; redirect: 'error'; credentials: 'omit'; cache: 'no-store' }>;
export type WireResponse = Readonly<{ status: number; body: unknown; contentType?: string }>;
/** Host must enforce TLS, exact origin, no redirects, no ambient credentials, bounded body and timeout. */
export type Transport = (request: WireRequest) => Promise<WireResponse>;
export type ActivityEntry = Readonly<{ id: string; message: string; publishedAt: string; hasPhoto: boolean }>;
export type ActivityPage = Readonly<{ spotId: string; items: readonly ActivityEntry[]; nextCursor: string | null }>;
export type Receipt = Readonly<{ id: string; state: 'pending' }>;
export type Photo = Readonly<{ mediaType: 'image/webp'; rightsDeclared: true; photoBase64: string }>;
export type Draft = Readonly<{ message: string; photo?: Photo }>;
export type SubmissionState = Readonly<{ phase: 'idle' | 'ready' | 'sending' | 'session-required' | 'invalid' | 'spot-unavailable' | 'quota' | 'conflict' | 'uncertain' | 'accepted'; mayHaveEffect: boolean; receipt: Receipt | null }>;
export type FeedState = Readonly<{ phase: 'idle' | 'loading' | 'ready' | 'error' | 'restart-required' | 'not-found'; items: readonly ActivityEntry[]; nextCursor: string | null }>;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const token = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_BYTES = 2_000_000;
export class ConsumerError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'ConsumerError'; this.code = code; }
}
function requireValue(value: unknown, code: string): asserts value { if (!value) throw new ConsumerError(code); }
function id(value: unknown): value is string { return typeof value === 'string' && uuid.test(value); }
function record(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(k=>Object.prototype.hasOwnProperty.call(value,k));
}
/** Portable canonical HTTPS DNS/IPv4 authority; no reliance on partial RN URL polyfills. */
export function canonicalOrigin(value: string): string {
  requireValue(typeof value==='string'&&value.length<=270,'INVALID_ORIGIN');
  const match=/^https:\/\/([a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?\/?$/.exec(value);
  requireValue(match,'INVALID_ORIGIN');const host=match[1]??'',port=match[2];
  requireValue(host.length<=253&&host.split('.').every(label=>label.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)),'INVALID_ORIGIN');
  const labels=host.split('.');const last=labels[labels.length-1]??'';
  if(/^(?:[0-9]+|0x[0-9a-f]+)$/.test(last))requireValue(labels.length===4&&labels.every(label=>/^(?:0|[1-9][0-9]{0,2})$/.test(label)&&Number(label)<=255),'INVALID_ORIGIN');
  requireValue(port===undefined||Number(port)<=65535&&Number(port)!==443,'INVALID_ORIGIN');
  return 'https://'+host+(port===undefined?'':':'+port);
}
export function validMessage(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048 || value !== value.trim()) return false;
  const chars = Array.from(value);
  return chars.length >= 1 && chars.length <= 1024 && chars.every(c => { const cp = c.codePointAt(0) ?? -1; return cp >= 32 && !(cp >= 127 && cp <= 159) && !(cp >= 0xd800 && cp <= 0xdfff) && c !== '<' && c !== '>'; });
}
function webpHeader(bytes: Uint8Array, length: number): boolean {
  if (bytes.length < 12 || length < 20 || length > MAX_BYTES) return false;
  const h = [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80];
  if (h.some((v,i) => (i < 4 || i >= 8) && bytes[i] !== v)) return false;
  return (bytes[4] ?? 0) + (bytes[5] ?? 0)*256 + (bytes[6] ?? 0)*65536 + (bytes[7] ?? 0)*16777216 + 8 === length;
}
export function validatePhotoBase64(raw: string): string {
  requireValue(typeof raw === 'string' && raw.length >= 28 && raw.length <= 4 * Math.ceil(MAX_BYTES / 3) && raw.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(raw), 'INVALID_PHOTO');
  const pad = raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0;
  const len = raw.length / 4 * 3 - pad;
  const last = alphabet.indexOf(raw.charAt(raw.length - 1 - pad));
  requireValue(pad === 0 || last % (pad === 2 ? 16 : 4) === 0, 'INVALID_PHOTO');
  const prefix = new Uint8Array(12);
  for (let i=0,j=0;i<16;i+=4,j+=3) {
    const n = alphabet.indexOf(raw.charAt(i))*262144 + alphabet.indexOf(raw.charAt(i+1))*4096 + alphabet.indexOf(raw.charAt(i+2))*64 + alphabet.indexOf(raw.charAt(i+3));
    prefix[j] = n >>> 16; prefix[j+1] = (n >>> 8)&255; prefix[j+2] = n&255;
  }
  requireValue(webpHeader(prefix,len), 'INVALID_PHOTO');
  return raw;
}
export function photoDataUri(bytes: Uint8Array): string {
  requireValue(webpHeader(bytes,bytes.length), 'INVALID_PHOTO_RESPONSE');
  const parts: string[] = [];let chunk='';
  for(let i=0;i<bytes.length;i+=3){
    const a=bytes[i]??0,b=bytes[i+1]??0,c=bytes[i+2]??0,n=a*65536+b*256+c;
    chunk+=alphabet.charAt(n>>>18)+alphabet.charAt((n>>>12)&63)+(i+1<bytes.length?alphabet.charAt((n>>>6)&63):'=')+(i+2<bytes.length?alphabet.charAt(n&63):'=');
    if(chunk.length>=4096){parts.push(chunk);chunk='';}
  }
  return 'data:image/webp;base64,'+parts.join('')+chunk;
}
function readReceipt(raw: unknown): Receipt {
  requireValue(record(raw,['id','state']) && id(raw.id) && raw.state === 'pending','INVALID_RECEIPT');
  return Object.freeze({id:raw.id,state:'pending'});
}
function precedes(a:ActivityEntry,b:ActivityEntry):boolean { return a.publishedAt>b.publishedAt || a.publishedAt===b.publishedAt && a.id>b.id; }
function readPage(raw: unknown, spotId: string, limit: number): ActivityPage {
  requireValue(record(raw,['spotId','items','nextCursor']) && raw.spotId === spotId && Array.isArray(raw.items) && raw.items.length<=limit && (raw.nextCursor===null || id(raw.nextCursor)), 'INVALID_FEED');
  const items:ActivityEntry[]=[];
  for(const candidate of raw.items){
    requireValue(record(candidate,['id','message','publishedAt','hasPhoto']) && id(candidate.id) && validMessage(candidate.message) && typeof candidate.publishedAt==='string' && utc.test(candidate.publishedAt) && Number.isFinite(Date.parse(candidate.publishedAt)) && typeof candidate.hasPhoto==='boolean','INVALID_FEED_ITEM');
    const item=Object.freeze({id:candidate.id,message:candidate.message,publishedAt:candidate.publishedAt,hasPhoto:candidate.hasPhoto});
    const previous=items[items.length-1];
    requireValue(!previous || precedes(previous,item),'INVALID_FEED_ORDER');
    requireValue(!items.some(x=>x.id===item.id),'INVALID_FEED_DUPLICATE');
    items.push(item);
  }
  requireValue(raw.nextCursor===null || items.length===limit && items[items.length-1]?.id===raw.nextCursor,'INVALID_FEED_CURSOR');
  return Object.freeze({spotId,items:Object.freeze(items),nextCursor:raw.nextCursor});
}
function errorCode(raw: unknown): string | null { return record(raw,['error']) && record(raw.error,['code']) && typeof raw.error.code==='string' ? raw.error.code : null; }
const cleanState=(phase:SubmissionState['phase']='idle',mayHaveEffect=false,receipt:Receipt|null=null):SubmissionState=>Object.freeze({phase,mayHaveEffect,receipt});
const cleanFeed=(phase:FeedState['phase']='idle',items:readonly ActivityEntry[]=[],nextCursor:string|null=null):FeedState=>Object.freeze({phase,items:Object.freeze([...items]),nextCursor});
export type IntentJournal=Readonly<{exclusive:<T>(scope:string,work:()=>Promise<T>)=>Promise<T>;read:(scope:string)=>Promise<string|null>;save:(scope:string,body:string)=>Promise<void>;replace:(scope:string,previous:string,next:string)=>Promise<void>;clear:(scope:string,body:string)=>Promise<void>}>;
export function createReportClient(options: Readonly<{ origin:string; transport:Transport; newUuid:()=>string; journal?:IntentJournal }>) {
  const origin=canonicalOrigin(options.origin),transport=options.transport,newUuid=options.newUuid,journal=options.journal;
  async function call(path:string,method:'GET'|'POST',session?:Session,body?:string,binary?:true):Promise<WireResponse> {
    const request:WireRequest=Object.freeze({origin,path,method,redirect:'error',credentials:'omit',cache:'no-store',...(session?{token:session.accessToken}:{}),...(body===undefined?{}:{body}),...(binary?{binary}:{})});
    try {const response=await transport(request);requireValue(Number.isInteger(response.status)&&response.status>=100&&response.status<=599,'INVALID_RESPONSE');return response;} catch {throw new ConsumerError('TRANSPORT_UNCERTAIN');}
  }
  const validSession=(session:Session|null|undefined,owner:string):session is Session=>!!session && session.origin===origin && session.accountId===owner && id(owner) && typeof session.accessToken==='string' && token.test(session.accessToken);
  async function checkSession(session:Session,owner:string):Promise<boolean>{
    if(!validSession(session,owner))return false;
    const r=await call('/v1/auth/session','GET',session);
    if(r.status===401||r.status===403)return false;
    requireValue(r.status===200&&record(r.body,['accountId'])&&id(r.body.accountId),'SESSION_UNPROVEN');
    return r.body.accountId===owner;
  }
  async function page(spotId:string,after:string|null=null,limit=20):Promise<ActivityPage>{
    requireValue(id(spotId)&&(after===null||id(after))&&Number.isInteger(limit)&&limit>=1&&limit<=50,'INVALID_QUERY');
    const r=await call(`/v1/spots/${spotId}/activity?limit=${limit}${after===null?'':`&after=${after}`}`,'GET');
    if(r.status===400&&errorCode(r.body)==='INVALID_REQUEST'&&after!==null)throw new ConsumerError('RESTART_REQUIRED');
    if(r.status===404&&errorCode(r.body)==='NOT_FOUND')throw new ConsumerError('NOT_FOUND');
    requireValue(r.status===200,'FEED_UNAVAILABLE');
    return readPage(r.body,spotId,limit);
  }
  async function photo(spotId:string,entryId:string):Promise<string>{
    requireValue(id(spotId)&&id(entryId),'INVALID_QUERY');
    const r=await call(`/v1/spots/${spotId}/activity/${entryId}/photo`,'GET',undefined,undefined,true);
    requireValue(r.status===200&&r.contentType==='image/webp'&&r.body instanceof Uint8Array,'PHOTO_UNAVAILABLE');
    return photoDataUri(r.body);
  }
  function submission(spotId:string,owner:string,restored?:string){
    requireValue(id(spotId)&&id(owner),'INVALID_SCOPE');
    let state=cleanState(),intent:Readonly<{key:string;body:string}>|null=null,inFlight=false,confirmed:string|null=null,durable=false;
    const journalRecord=(body:string,receipt:Receipt|null)=>JSON.stringify({version:1,body,receipt});
    const scope=origin+'\n'+owner+'\n'+spotId;
    if(restored!==undefined){
      requireValue(typeof restored==='string'&&restored.length<=2_800_000,'INVALID_RESTORED_INTENT');
      const stored:unknown=JSON.parse(restored);requireValue(record(stored,['version','body','receipt'])&&stored.version===1&&typeof stored.body==='string','INVALID_RESTORED_INTENT');
      const body=stored.body;const raw:unknown=JSON.parse(body);requireValue(raw!==null&&typeof raw==='object'&&!Array.isArray(raw),'INVALID_RESTORED_INTENT');
      const p=raw as Record<string,unknown>;requireValue(record(p,p.photo===undefined?['submissionKey','spotId','message']:['submissionKey','spotId','message','photo'])&&id(p.submissionKey)&&p.spotId===spotId&&validMessage(p.message),'INVALID_RESTORED_INTENT');
      if(p.photo!==undefined)requireValue(record(p.photo,['mediaType','rightsDeclared','photoBase64'])&&p.photo.mediaType==='image/webp'&&p.photo.rightsDeclared===true&&typeof p.photo.photoBase64==='string'&&validatePhotoBase64(p.photo.photoBase64),'INVALID_RESTORED_INTENT');
      requireValue(JSON.stringify({submissionKey:p.submissionKey,spotId,message:p.message,...(p.photo===undefined?{}:{photo:p.photo})})===body,'INVALID_RESTORED_INTENT');
      const receipt=stored.receipt===null?null:readReceipt(stored.receipt);requireValue(journalRecord(body,receipt)===restored,'INVALID_RESTORED_INTENT');
      durable=true;if(receipt){confirmed=restored;state=cleanState('accepted',true,receipt);}else{intent=Object.freeze({key:p.submissionKey as string,body});state=cleanState('uncertain',true);}
    }
    const listeners=new Set<()=>void>();const set=(next:SubmissionState)=>{state=next;for(const listener of listeners){try{listener();}catch{/* Observer failures cannot alter the operation. */}}};
    function begin(draft:Draft,session:Session){
      requireValue(!intent&&!inFlight&&state.phase==='idle','INTENT_ALREADY_EXISTS');requireValue(validSession(session,owner),'SESSION_REQUIRED');
      requireValue(record(draft, draft.photo===undefined?['message']:['message','photo'])&&validMessage(draft.message),'INVALID_MESSAGE');
      const p=draft.photo;let photo:Photo|undefined;
      if(p!==undefined){requireValue(record(p,['mediaType','rightsDeclared','photoBase64'])&&p.mediaType==='image/webp'&&p.rightsDeclared===true&&typeof p.photoBase64==='string','PHOTO_RIGHTS_REQUIRED');photo=Object.freeze({mediaType:'image/webp',rightsDeclared:true,photoBase64:validatePhotoBase64(p.photoBase64)});}
      const key=newUuid();requireValue(id(key),'INVALID_INTENT_ID');
      intent=Object.freeze({key,body:JSON.stringify({submissionKey:key,spotId,message:draft.message,...(photo?{photo}:{})})});set(cleanState('ready'));
    }
    async function submit(session:Session|null):Promise<SubmissionState>{
      requireValue(intent&&state.phase!=='accepted'&&!inFlight,'INTENT_NOT_RETRYABLE');
      if(!validSession(session,owner)){set(cleanState('session-required',state.mayHaveEffect));return state;}
      const captured=Object.freeze({origin:session.origin,accountId:session.accountId,accessToken:session.accessToken}),body=intent.body;
      let prior=state.mayHaveEffect;inFlight=true;set(cleanState('sending',prior));
      const attempt=async()=>{
        let authorized=false;
        try{authorized=await checkSession(captured,owner);}catch{set(cleanState('uncertain',prior));return state;}
        if(!authorized){set(cleanState('session-required',prior));return state;}
        const pending=journalRecord(body,null);
        if(journal){try{
          // Every context holds the scope lock from the read through the outcome CAS.
          // A restored/stale controller must never recreate a journal another context cleared.
          const stored=await journal.read(scope);
          if(stored===null){if(durable){set(cleanState('conflict',true));return state;}}
          else if(stored===pending){prior=true;durable=true;}
          else {
            const parsed:unknown=JSON.parse(stored);
            if(record(parsed,['version','body','receipt'])&&parsed.version===1&&parsed.body===body&&parsed.receipt!==null){
              const receipt=readReceipt(parsed.receipt);requireValue(journalRecord(body,receipt)===stored,'INVALID_RESTORED_INTENT');
              confirmed=stored;durable=true;intent=null;set(cleanState('accepted',true,receipt));return state;
            }
            set(cleanState('conflict',true));return state;
          }
          await journal.save(scope,pending);durable=true;
        }catch{set(cleanState('uncertain',true));return state;}}
        set(cleanState('sending',true));
        let r:WireResponse;
        try{r=await call('/v1/reports','POST',captured,body);}catch{set(cleanState('uncertain',true));return state;}
        if(r.status===200){try{const receipt=readReceipt(r.body);if(journal){const next=journalRecord(body,receipt);await journal.replace(scope,pending,next);confirmed=next;}set(cleanState('accepted',true,receipt));intent=null;}catch{set(cleanState('uncertain',true));}return state;}
        const code=errorCode(r.body);
        const definitive=r.status===401&&code==='INVALID_CREDENTIALS'||r.status===429&&code==='RATE_LIMITED'||r.status===404&&code==='SPOT_NOT_AVAILABLE'||r.status===400&&code==='INVALID_REQUEST'||r.status===413&&code==='PAYLOAD_TOO_LARGE'||r.status===415&&code==='UNSUPPORTED_MEDIA_TYPE';
        if(journal&&!prior&&definitive){try{await journal.clear(scope,pending);durable=false;}catch{set(cleanState('uncertain',true));return state;}}
        if(r.status===401&&code==='INVALID_CREDENTIALS')set(cleanState('session-required',prior));
        else if(r.status===429&&code==='RATE_LIMITED')set(cleanState('quota',prior));
        else if(r.status===404&&code==='SPOT_NOT_AVAILABLE')set(cleanState('spot-unavailable',prior));
        else if((r.status===400&&code==='INVALID_REQUEST')||(r.status===413&&code==='PAYLOAD_TOO_LARGE')||(r.status===415&&code==='UNSUPPORTED_MEDIA_TYPE'))set(cleanState('invalid',prior));
        else if(r.status===409&&code==='REPORT_CONFLICT')set(cleanState('conflict',true));
        else set(cleanState('uncertain',true));
        return state;
      };
      try{return journal?await journal.exclusive(scope,attempt):await attempt();}catch{set(cleanState('uncertain',true));return state;}finally{inFlight=false;}
    }
    function discard(session:Session){requireValue(validSession(session,owner)&&!inFlight&&!state.mayHaveEffect&&state.phase!=='accepted','INTENT_DISCARD_REFUSED');intent=null;set(cleanState());}
    function newReport(session:Session):void|Promise<void>{requireValue(validSession(session,owner)&&!inFlight&&state.phase==='accepted'&&!intent,'INTENT_RESET_REFUSED');
      if(!journal){set(cleanState());return;}
      requireValue(confirmed!==null,'INTENT_RESET_REFUSED');const expected=confirmed;inFlight=true;
      return (async()=>{try{await journal.exclusive(scope,async()=>{requireValue(await checkSession(session,owner),'SESSION_UNPROVEN');requireValue(await journal.read(scope)===expected,'JOURNAL_CONFLICT');await journal.clear(scope,expected);confirmed=null;durable=false;set(cleanState());});}finally{inFlight=false;}})();
    }
    return Object.freeze({origin,spotId,owner,begin,submit,discard,newReport,getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};}});
  }
  function feed(spotId:string,limit=20){
    requireValue(id(spotId)&&Number.isInteger(limit)&&limit>=1&&limit<=50,'INVALID_SCOPE');
    let generation=0,state=cleanFeed();const listeners=new Set<()=>void>();const set=(v:FeedState)=>{state=v;for(const f of listeners){try{f();}catch{/* Observer failures cannot alter the feed. */}}};
    function reset(){generation++;set(cleanFeed());}
    async function load(append=false){
      if(state.phase==='loading')return;
      if(append&&(state.phase!=='ready'||state.nextCursor===null))return;
      const current=++generation,previous=append?state.items:[],after=append?state.nextCursor:null;set(cleanFeed('loading',previous,after));
      try{const p=await page(spotId,after,limit);if(current!==generation)return;
        const before=previous[previous.length-1],first=p.items[0];requireValue(!before||!first||precedes(before,first),'INVALID_FEED_ORDER');requireValue(!p.items.some(x=>previous.some(y=>y.id===x.id)),'INVALID_FEED_DUPLICATE');set(cleanFeed('ready',[...previous,...p.items],p.nextCursor));
      }catch(e){if(current!==generation)return;set(cleanFeed(e instanceof ConsumerError&&e.code==='RESTART_REQUIRED'?'restart-required':e instanceof ConsumerError&&e.code==='NOT_FOUND'?'not-found':'error'));}
    }
    return Object.freeze({spotId,reset,load,getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};}});
  }
  async function restoreSubmission(spotId:string,owner:string,session:Session){
    requireValue(validSession(session,owner)&&id(spotId),'SESSION_REQUIRED');
    requireValue(await checkSession(session,owner),'SESSION_UNPROVEN');
    const raw=journal?await journal.read(origin+'\n'+owner+'\n'+spotId):null;
    return submission(spotId,owner,raw??undefined);
  }
  return Object.freeze({origin,page,photo,submission,restoreSubmission,feed});
}
export type ReportClient=ReturnType<typeof createReportClient>;
export type SubmissionController=ReturnType<ReportClient['submission']>;
export type FeedController=ReturnType<ReportClient['feed']>;
