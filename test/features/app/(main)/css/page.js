import Link from 'next/link';
import './page.css';
import { More } from './more';

export default function Page() {
  return <><h1>Styles</h1><p id="shared">shared</p><More /><Link id="to-next" href="/css/next" prefetch={false}>next</Link></>;
}
