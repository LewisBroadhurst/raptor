"use client"; import { memo, useDeferredValue, useOptimistic, useState, useTransition } from 'react';
// 40 rows of 5 ms: far more than a frame, so React shows what is urgent before it is done too.
function Row({ of }) { globalThis.__rows = (globalThis.__rows ?? 0) + 1; const end = performance.now() + 5; while (performance.now() < end); return <li>{of}</li>; }
const List = memo(({ id, of }) => <ul id={id}>{Array.from({ length: of ? 40 : 1 }, (_, i) => <Row key={i} of={of} />)}</ul>);
export default function T() {
  const [tab, setTab] = useState(''); const [n, setN] = useState(1); const [busy, start] = useTransition();
  const [text, setText] = useState(''); const late = useDeferredValue(text);
  const [saved, setSaved] = useState('old'); const [hoped, hope] = useOptimistic(saved);
  const save = () => start(async () => { hope('new?'); await new Promise((r) => setTimeout(r, 200)); start(() => setSaved('new')); });
  return <>
    <button id="turn" onClick={() => { start(() => { setTab('two'); setN((x) => x * 10); }); setN((x) => x + 1); }}>{busy ? 'busy' : 'idle'} {n} {tab}</button>
    <ul id="tab">{Array.from({ length: tab ? 40 : 1 }, (_, i) => <Row key={i} of={tab} />)}</ul>
    <input id="type" value={text} onChange={(e) => setText(e.target.value)} /><List id="found" of={late} />
    <button id="save" onClick={save}>{hoped}</button>
  </>;
}
