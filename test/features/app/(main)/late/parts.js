'use client';
import { Children, createContext, useContext, useEffect, useId, useLayoutEffect, useState, useTransition } from 'react';
export function Drawer({ children }) {
  const [open, setOpen] = useState(false); const [n, setN] = useState(0); const [busy, start] = useTransition();
  return <div><button id="add" onClick={() => setN(n + 1)}>{n}</button><button id="open" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Open'}</button><button id="gently" onClick={() => start(() => setOpen(!open))}>{busy ? 'busy' : 'idle'}</button>{open && <aside>{children}</aside>}</div>;
}
const log = (x) => (window.__log ||= []).push(x);
/** Draws what it is given, and says how often it and its effects ran. */
export function Frame({ children }) {
  const id = useId(); const [n, setN] = useState(0);
  useLayoutEffect(() => { log('layout'); return () => log('layout off'); }, []);
  useEffect(() => { log('effect'); return () => log('effect off'); }, []);
  return <section id="frame" data-id={id}><label htmlFor={id}>Name</label><input id={id} /><button id="add" onClick={() => setN(n + 1)}>{n}</button>{children}<i id="last">last</i></section>;
}
/** Shows something else until the browser is ready, as many sites do. */
export function Ready({ children }) {
  const [ready, set] = useState(false);
  useEffect(() => set(true), []);
  return ready ? <section id="ready"><b>Shop</b>{children}</section> : <p id="skeleton">Loading the shop</p>;
}
const Open = createContext();
export function Dialog({ children }) { const [open, set] = useState(false); return <Open.Provider value={open}><button id="open" onClick={() => set(!open)}>Open</button>{children}</Open.Provider>; }
export function Overlay() { return useContext(Open) && <div id="overlay" />; }
export function Content({ children }) { return useContext(Open) && <aside>{children}</aside>; }
export function List({ children }) { return <ul>{Children.map(children, (x) => <li>{x}</li>)}</ul>; }
export const Unused = () => null;
