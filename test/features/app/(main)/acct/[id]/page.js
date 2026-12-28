import { gate } from '../../late/gate';
export default async function P({ params, searchParams }) { const { id } = await searchParams; await (id ? gate(id) : new Promise((r) => setTimeout(r, 700))); return <h1>Account {(await params).id}</h1>; }
