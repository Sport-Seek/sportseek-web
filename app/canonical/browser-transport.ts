import {canonicalOrigin,type Transport} from './report-client';
import {validateWire,MAX_JSON_BYTES,MAX_MEDIA_BYTES} from './host';
export async function boundedResponse(response:Response,limit:number):Promise<Uint8Array>{
  const length=response.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){await response.body?.cancel();throw Error('RESPONSE_LIMIT');}
  if(!response.body)return new Uint8Array(0);
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw Error('RESPONSE_LIMIT');}chunks.push(value);}const result=new Uint8Array(total);let offset=0;for(const c of chunks){result.set(c,offset);offset+=c.byteLength;}return result;}finally{reader.releaseLock();}
}
export function browserTransport(origin:string,request:typeof fetch=fetch):Transport{
  const fixed=canonicalOrigin(origin);
  return async r=>{const p=validateWire(r,fixed);const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    try{const response=await request('/api/canonical'+r.path,{method:r.method,headers:{...(r.token?{Authorization:'Bearer '+r.token}:{}),...(r.body!==undefined?{'Content-Type':'application/json'}:{})},...(r.body!==undefined?{body:r.body}:{}),signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
      if(response.redirected||response.status>=300&&response.status<400)throw Error('REDIRECT_REFUSED');
      const contentType=response.headers.get('content-type')?.split(';')[0]?.trim(),binary=p.binary&&response.status===200;
      const bytes=await boundedResponse(response,binary?MAX_MEDIA_BYTES:MAX_JSON_BYTES);
      if(binary){if(contentType!=='image/webp')throw Error('INVALID_MEDIA');return{status:response.status,body:bytes,contentType};}
      if(response.status===204&&bytes.length===0)return{status:204,body:null};
      if(contentType!=='application/json')throw Error('INVALID_RESPONSE_TYPE');return{status:response.status,body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown,contentType};
    }finally{clearTimeout(timer);}
  };
}
