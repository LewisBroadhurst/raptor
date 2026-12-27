'use client';
import { createContext, memo, useContext, useState, useSyncExternalStore } from 'react';

// As a table of Radix checkboxes with a store does: every row hears of a change by itself, and tells its mark through a context.
const store = { all: 0, rows: new Set(), order: [] };
const listen = (row) => { store.rows.add(row); return () => store.rows.delete(row); };
const Checked = createContext(0);
const Mark = memo(function Mark() {
  const on = useContext(Checked);
  store.order.push('mark');
  return <i>{on}</i>;
});
const Box = memo(function Box() {
  const on = useSyncExternalStore(listen, () => store.all, () => 0);
  store.order.push('box');
  return <Checked.Provider value={on}><b><Mark /></b></Checked.Provider>;
});

export default function Page() {
  const [drawn, setDrawn] = useState([]);
  const all = () => { store.order = []; store.all++; store.rows.forEach((row) => row()); setTimeout(() => setDrawn(store.order), 100); };
  return (
    <>
      <h1>Boxes</h1>
      <button id="all" onClick={all}>Select all</button>
      <p id="boxes">{Array.from({ length: 300 }, (_, row) => <Box key={row} />)}</p>
      <p id="drawn">{drawn.join()}</p>
    </>
  );
}
