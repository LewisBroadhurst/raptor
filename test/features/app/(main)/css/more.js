'use client';
import dynamic from 'next/dynamic';
import { useState } from 'react';

const Late = dynamic(() => import('./late'), { loading: () => <p>loading</p> });
export function More() {
  const [on, set] = useState(false);
  return <><button id="more" onClick={() => set(!on)}>more</button>{on && <Late />}</>;
}
