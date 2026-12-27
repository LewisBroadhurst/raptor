import { Suspense } from 'react'; import { connection } from 'next/server';
import Counter from '../../counter'; import { Cart } from '../cart'; import { Content, Dialog, Drawer, Frame, List, Overlay, Ready } from '../parts';
export default async function Page({ params, searchParams }) {
  await connection();
  const { kind } = await params; const { id } = await searchParams;
  const cart = <Cart id={id} />;
  return <><h1 id={kind}>{kind}</h1>{{
    drawer: <Drawer>{cart}</Drawer>,
    boundary: <Suspense fallback={<p id="wait">Wait</p>}><Drawer>{cart}</Drawer></Suspense>,
    inside: <Drawer><div><i>Yours: </i>{cart}</div></Drawer>,
    drawn: <Frame>{cart}<p>one</p><Cart id={`${id}-2`} name="second" />tail<p>two</p></Frame>,
    ready: <Ready>{cart}</Ready>,
    dialog: <Dialog><Overlay /><Content>{cart}</Content></Dialog>,
    list: <List>{cart}<p>one</p></List>,
  }[kind]}<Counter id="after" /></>;
}
