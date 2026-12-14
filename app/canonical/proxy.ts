import {canonicalOrigin} from './report-client';
import {routePolicy,MAX_JSON_BYTES,MAX_MEDIA_BYTES,MAX_WIRE_BYTES} from './host';
import {boundedResponse} from './browser-transport';
const err=(status:number)=>Response.json({error:{code:'CANONICAL_TRANSPORT_UNAVAILABLE'}},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
/** Configured server authority only. Incoming host/header/query cannot select an upstream. */
export async function forwardCanonical(req:Request,config:{apiOrigin:string;webOrigin:string},request:typeof fetch=fetch):Promise<Response>{
  try{
    const upstream=canonicalOrigin(config.apiOrigin),web=canonicalOrigin(config.webOrigin);const url=new URL(req.url);const prefix='/api/canonical';
    if(!url.pathname.startsWith(prefix+'/')||url.hash||url.username||url.password)return err(400);
    const path=url.pathname.slice(prefix.length)+url.search;const policy=routePolicy(path,req.method);
    const browserOrigin=req.headers.get('origin');const site=req.headers.get('sec-fetch-site');
    if(browserOrigin!==null&&browserOrigin!==web||site!==null&&site!=='same-origin'||req.method==='POST'&&browserOrigin!==web)return err(403);
    const bearer=req.headers.get('authorization');if(policy.auth?!/^Bearer [A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(bearer??''):bearer!==null)return err(403);
    if(req.headers.has('content-encoding')||req.headers.has('transfer-encoding')&&req.headers.has('content-length'))return err(400);
    let body:Uint8Array|undefined;
    if(policy.body){if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('content-type')??''))return err(415);const lim=path==='/v1/reports'?MAX_WIRE_BYTES:8192;const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>lim))return err(413);
      const reader=req.body?.getReader();if(!reader)return err(400);const chunks:Uint8Array[]=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>lim){await reader.cancel();return err(413);}chunks.push(value);}if(total===0||declared!==null&&total!==Number(declared))return err(400);body=new Uint8Array(total);let offset=0;for(const c of chunks){body.set(c,offset);offset+=c.byteLength;}}finally{reader.releaseLock();}
    }else if(req.body!==null||Number(req.headers.get('content-length')??0)!==0)return err(400);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);const abort=()=>controller.abort();req.signal.addEventListener('abort',abort,{once:true});
    try{if(req.signal.aborted)controller.abort();const res=await request(upstream+path,{method:req.method,headers:{...(bearer?{Authorization:bearer}:{}),...(body?{'Content-Type':'application/json','Content-Length':String(body.byteLength)}:{})},...(body?{body:body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength) as ArrayBuffer}:{}),signal:controller.signal,redirect:'error',cache:'no-store',credentials:'omit'});
      if(res.redirected||res.status>=300&&res.status<400){await res.body?.cancel();return err(502);}
      const media=policy.binary&&res.status===200;const type=res.headers.get('content-type')?.split(';')[0]?.trim();const bytes=await boundedResponse(res,media?MAX_MEDIA_BYTES:MAX_JSON_BYTES);
      if(res.status===204){if(bytes.length!==0)return err(502);return new Response(null,{status:204,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
      if(type!==(media?'image/webp':'application/json'))return err(502);
      return new Response(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,{status:res.status,headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);}
  }catch{return err(503);}
}
