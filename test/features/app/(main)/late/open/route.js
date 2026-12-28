import { gate } from '../gate';
export async function GET(request) { gate(new URL(request.url).searchParams.get('id')).open(); return new Response('open'); }
