import Link from 'next/link';
import { Styled } from './styled';

export default function Page() {
  return <><h1>Next</h1><Styled /><Link id="to-css" href="/css">back</Link></>;
}
