'use client';
import { Children, cloneElement, createContext, memo, useContext, useState } from 'react';

const log = (name) => (event) => window.__log.push(`${name}:${event.target.type}`);
const TYPES = ['text', 'checkbox', 'radio', 'file', 'range', 'color', 'number', undefined];

/** `step` 1 swaps the types. The props come in an order in which `type` is not there yet for `onChange`. */
function Inputs({ step }) {
  return TYPES.map((type, i) => {
    const now = step ? TYPES[(i + 1) % TYPES.length] : type;
    // React hears of these two at the click, before their `input` event. Raptor hears of them after it.
    const box = /checkbox|radio/.test(now);
    return <input key={i} onChange={log('change')} onInput={box ? undefined : log('input')} type={now} />;
  });
}

function Others({ step }) {
  const later = step ? { onChange: log('later'), onChangeCapture: log('capture') } : {};
  return (
    <form onChange={log('form')}>
      <input {...later} />
      <input onChange={step ? undefined : log('gone')} />
      <input onChange={log('change')} {...(step && { onInput: log('input') })} />
      <textarea onChange={log('change')} onInput={log('input')} />
      <select onChange={log('change')} defaultValue="2"><option>1</option><option>2</option></select>
      <my-el onChange={log('custom')} onfooBar={log('fooBar')} className={step ? 'b' : 'a'} strokeWidth="1" data={{ a: 1 }.a} />
    </form>
  );
}

function Attributes({ step }) {
  const style = step ? { width: 20, '--a': 6, color: null } : { width: 10, lineHeight: 2, opacity: 0.5, '--a': 5, color: 'red', margin: 0 };
  return (
    <div id="attributes">
      <p className={step ? '' : 'a'} style={style} translate={step ? undefined : 'no'} title={null} suppressHydrationWarning data-on={!step} aria-hidden={!!step} />
      <p class={step ? 'c' : 'b'} id={null} lang={undefined} />
      <a download={!step} href={null}>a</a>
      <input defaultValue="d" value={undefined} disabled={!step} className="x" onChange={() => {}} />
      <input defaultChecked type="checkbox" value="v" readOnly />
      <svg viewBox="0 0 1 1" className="s"><path strokeWidth={step ? 3 : 2} strokeLinecap="round" pathLength={3} clipPath="url(#a)" maskType="alpha" className={step ? null : 'p'} /></svg>
      <td colSpan={2} rowSpan={step ? null : 3} />
    </div>
  );
}

// As Radix and Base UI do: puts its own props together with those of the element it is given.
function Slot({ children, ref, ...own }) {
  const child = Children.only(children);
  const props = { ...own, ...child.props };
  for (const k in child.props) if (/^on[A-Z]/.test(k) && own[k]) props[k] = (e) => { child.props[k](e); own[k](e); };
  props.className = [own.className, child.props.className].join(' ');
  props.style = { ...own.style, ...child.props.style };
  const inner = child.props.ref;
  return cloneElement(child, { ...props, ref: (el) => { ref(el); inner(el); } });
}
const refs = [];

const Value = createContext();
const VALUES = [null, undefined, 0, '', '0', false];
const Reader = memo(() => { const v = useContext(Value); return `${typeof v} ${v}`; });

export function Elements() {
  const [step, setStep] = useState(0);
  const [round, setRound] = useState(0);
  const [at, setAt] = useState(0);
  return (
    <>
      <button id="step" onClick={() => setStep(1)}>Change them</button>
      <button id="round" onClick={() => { setStep(0); setRound(1); }}>Draw them anew</button>
      <button id="value" onClick={() => setAt(at + 1)}><Value value={VALUES[at]}><Reader /></Value></button>
      <section key={round}>
        <Inputs step={step} />
        <Others step={step} />
        <Attributes step={step} />
        <Slot className="own" style={{ width: 1, height: 2 }} onChange={log('slot')} ref={(el) => { if (el) refs[0] = el; }}>
          <input id="slotted" className="child" style={{ width: 3 }} onChange={log('child')} ref={(el) => { if (el) window.__same = refs[0] === el; }} />
        </Slot>
      </section>
    </>
  );
}
