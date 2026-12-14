import {canonicalOrigin} from './report-client';
export function canonicalConfig(){const api=process.env.SPORTSEEK_CANONICAL_API_ORIGIN,web=process.env.SPORTSEEK_CANONICAL_WEB_ORIGIN;if(!api||!web)return null;try{return{apiOrigin:canonicalOrigin(api),webOrigin:canonicalOrigin(web)};}catch{return null;}}
