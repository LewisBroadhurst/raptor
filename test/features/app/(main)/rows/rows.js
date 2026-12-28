'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// Attached before the list is.
export const Press = () => {
  const [n, set] = useState(0);
  useLayoutEffect(() => { window.__on = true; }, []);
  return <button id="press" onClick={() => set(n + 1)}>{n}</button>;
};

const Name = ({ i }) => {
  const ref = useRef(null);
  if (typeof window !== 'undefined') window.__drawn = (window.__drawn ?? 0) + 1;
  // It has to be there by now.
  useEffect(() => { if (!ref.current) window.__early = (window.__early ?? 0) + 1; }, []);
  return <b ref={ref}>{`Row ${i}`}</b>;
};

const Row = ({ i }) => {
  const [n, set] = useState(0);
  return <li onClick={() => set(n + 1)}><Name i={i} /> {n}</li>;
};

// One long part.
export const Rows = () => <ul>{Array.from({ length: 5000 }, (_, i) => <Row key={i} i={i} />)}</ul>;
