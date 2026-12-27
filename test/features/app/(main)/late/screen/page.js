import { connection } from 'next/server'; import { Cart } from '../cart'; import { Drawer } from '../parts';
export default async function Page({ searchParams }) { await connection(); return <><h1 id="screen">screen</h1><Drawer><Cart id={(await searchParams).id} /></Drawer></>; }
