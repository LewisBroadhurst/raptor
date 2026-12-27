// Data that is late until a test asks for /late/open?id=...
const gates = (globalThis.__gates ??= new Map());
export function gate(id) {
  if (!gates.has(id)) { let open; const p = new Promise((r) => (open = r)); gates.set(id, Object.assign(p, { open })); setTimeout(open, 20000); }
  return gates.get(id);
}
