import {notFound} from 'next/navigation';
import {canonicalConfig} from './config';
import CanonicalHostView from './CanonicalHostView';
export const dynamic='force-dynamic';
export default function Page(){const c=canonicalConfig();if(!c)notFound();return <CanonicalHostView origin={c.apiOrigin}/>;}
