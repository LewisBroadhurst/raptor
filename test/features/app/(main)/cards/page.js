import { Card, Save } from './card';

export default function Page() {
  return <><h1>Cards</h1><ul>{Array.from({ length: 300 }, (_, i) => <li key={i}><Card><div><h2>{`Card ${i}`}</h2><p><Save /></p></div></Card></li>)}</ul></>;
}
