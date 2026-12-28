'use client';
// Each way to call redirect() in the browser.
import { redirect } from 'next/navigation';
import { startTransition, useState } from 'react';
import { go } from '../actions';

function Away({ type }) { redirect('/b', type); }
const wait = () => new Promise((r) => setTimeout(r, 50));
export default function L() {
  const [away, set] = useState(null);
  return <>
    <button id="render" onClick={() => set('replace')}>render</button>
    <button id="render-push" onClick={() => set('push')}>render, push</button>
    <button id="render-transition" onClick={() => startTransition(() => set('replace'))}>render in a transition</button>
    <button id="event" onClick={() => redirect('/b')}>event</button>
    <button id="transition" onClick={() => startTransition(() => redirect('/b'))}>transition</button>
    <button id="transition-later" onClick={() => startTransition(async () => { await wait(); redirect('/b'); })}>transition, later</button>
    <form action={() => redirect('/b')}><button id="form">form</button></form>
    <button id="action" onClick={() => go()}>action</button>
    <button id="action-transition" onClick={() => startTransition(async () => { await go(); })}>action in a transition</button>
    <form action={go}><button id="action-form">action in a form</button></form>
    {away && <Away type={away} />}
  </>;
}
