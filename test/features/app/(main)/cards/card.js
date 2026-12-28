'use client';
import { useEffect, useState } from 'react';

const useReady = () => {
  const [ready, set] = useState(false);
  useEffect(() => set(true), []);
  return ready;
};

// A card around what the server drew, which has a button of its own. Both change as soon as they are attached.
export const Card = ({ children }) => <article className={useReady() ? 'ready' : ''}>{children}</article>;
export const Save = () => <button className={useReady() ? 'ready' : ''}>Save</button>;
