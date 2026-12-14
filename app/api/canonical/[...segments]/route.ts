import {canonicalConfig} from '../../../canonical/config';
import {forwardCanonical} from '../../../canonical/proxy';
export const dynamic='force-dynamic';
export const runtime='nodejs';
async function handle(req:Request){const config=canonicalConfig();if(!config)return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});return forwardCanonical(req,config);}
export const GET=handle;
export const POST=handle;
