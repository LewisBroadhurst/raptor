'use client';
import dynamic from 'next/dynamic';
import { lazy, startTransition, use, useDeferredValue, useLayoutEffect, useState } from 'react';
const log = (x) => (window.__log ||= []).push(x);
const gates = {};
/** Late in the browser until a test calls window.__gates[name].open() or fail(). Nothing here has a Suspense around it. */
const when = (name) => (typeof window === 'undefined' ? Promise.resolve() : (gates[name] ??= new Promise((open, fail) => { (window.__gates ||= {})[name] = { open, fail: () => fail(new Error('No code')) }; })));
const load = (name) => () => Promise.all([import('./late'), when(name)]).then(([code]) => code);
const Late = dynamic(load('late')); const Other = dynamic(load('other')); const Lazy = lazy(load('lazy'));
function Data() { const [x] = useState('data'); useLayoutEffect(() => { log('data in'); return () => log('data out'); }, []); use(when('data')); return <p id="data">{x}</p>; }
/** On the page already when it waits. */
function Row({ name, late }) { const [n, set] = useState(0); useLayoutEffect(() => { log(`${name} ${late}`); }, [late]); if (late) use(when('row')); return <button id={`row-${name}`} onClick={() => set(n + 1)}>{name}{n}{late && ' new'}</button>; }
export function Bare() {
  const [on, set] = useState({}); const later = useDeferredValue(on.deferred);
  const flip = (...names) => set((o) => ({ ...o, ...Object.fromEntries(names.map((x) => [x, !o[x]])) }));
  return <><input id="field" />{['late', 'lazy', 'data', 'deferred', 'new', 'row', 'turn'].map((x) => <button key={x} id={`flip-${x}`} onClick={() => flip(x)}>{x}</button>)}
    <button id="flip-both" onClick={() => flip('late', 'other')}>both</button><button id="flip-gently" onClick={() => startTransition(() => flip('late'))}>gently</button>
    <main><div>{(on.late || later) && <Late id="late" />}</div>{on.other && <Other id="other" />}{on.lazy && <Lazy id="lazy" />}{on.data && <Data />}
      {(on.turn ? ['c', 'b', 'a'] : ['a', 'b', 'c']).map((x) => (x !== 'b' || on.new || on.row) && <Row key={x} name={x} late={x === 'b' && !!on.row} />)}</main></>;
}
export function First() { return <main><Late id="late" /></main>; }
