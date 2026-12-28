// Data that is late until a test asks for /late/open?id=...
const gates = (globalThis.__gates ??= new Map());
export function gate(id) {
  if (!gates.has(id)) { let open; const p = new Promise((r) => (open = r)); gates.set(id, Object.assign(p, { open })); setTimeout(open, 20000); }
  return gates.get(id);
}
/** Safari can keep the end of what has come so far until more does. So a little goes on coming until the gate opens. */
export async function* ticks(id) {
  let isOpen = false;
  gate(id).then(() => (isOpen = true));
  while (!isOpen) { await new Promise((r) => setTimeout(r, 100)); yield 0; }
}
