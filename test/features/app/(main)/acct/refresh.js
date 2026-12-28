'use client'; import { useRouter } from 'next/navigation'; export default function Refresh() { const r = useRouter(); return <button id="acct-refresh" onClick={() => r.refresh()}>refresh</button>; }
