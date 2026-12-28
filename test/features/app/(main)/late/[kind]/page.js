import { Suspense } from 'react'; import { connection } from 'next/server';
import Counter from '../../counter'; import { Cart } from '../cart'; import { ticks } from '../gate'; import { Content, Dialog, Drawer, Frame, List, Overlay, Ready, Unused } from '../parts';
// Safari shows nothing of a page that is still coming before it has about 200 letters.
const TEXT = 'The rest of this page is here at once. Only what is in the basket takes longer, and nobody has asked to see that yet. '.repeat(4);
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
  }[kind]}<Counter id="after" /><p>{TEXT}</p><Unused ticks={ticks(id)} /></>;
}
