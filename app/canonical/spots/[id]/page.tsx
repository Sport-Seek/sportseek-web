import {notFound} from 'next/navigation';
import {canonicalConfig} from '../../config';
import {canonicalId} from '../../host';
import CanonicalHostView from '../../CanonicalHostView';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;const c=canonicalConfig();if(!c||!canonicalId(id))notFound();return <CanonicalHostView key={id} origin={c.apiOrigin} spotId={id}/>;}
