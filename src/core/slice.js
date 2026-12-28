import options from './options';
import { again, urgently } from './component';
import { COMPONENT_DIRTY } from './constants';
import { commitRoot } from './diff/index';
import { begin } from './diff/later';

// Attaching to the server's page happens in parts. An element that came from
// the server's data is a safe place to stop: its extent on the page is known,
// and no component holds a ref inside it. So each one becomes a part of its
// own, with its own refs and effects:
//   - nothing in it needs code: it is left alone until something changes it
//   - on screen: attached first, as soon as its own code is here
//   - the rest: attached when the browser is idle, or once scrolled to
// Input attaches what it lands on at once. A press on a button whose code is
// still downloading is kept, and made when the button can answer.
// A component that changes waits for the parts inside it: they have to be
// attached to what the server drew before they can be told what is new.
// A long part gives way to the browser every few milliseconds. What is outside it
// can change in between. What it has drawn can't until all of it is attached:
// its refs and effects come then.
const SLICE = SLICE_MS;
const INPUT = 'pointerdown mousedown touchstart pointerover click keydown beforeinput input change submit focusin'.split(' ');

const parts = new Set();
// Those of them that can be attached now.
const near = new Set();
const far = new Set();
let half, // the part that is partly attached
	running,
	deadline = Infinity,
	posted,
	resting,
	idle = 0, // until when the browser has nothing better to do
	eye, // tells when a part comes on screen
	press,
	urgent = -1e9, // when the reader last did something
	channel;
const held = new Set();

/** Whether the current slice is used up. */
export const spent = () => performance.now() > deadline;

/** Whether a part is being attached, and so can be put off as a whole. */
export const attaching = () => running;

/** Leaves the rest of the running part for a later slice. */
export const park = (fn, args) => running.steps.push(fn, args);

function ready(p) {
	(p.near ? near : far).add(p);
	if (p.near) return;
	p.dom._part = p;
	(eye ||= new IntersectionObserver(seen)).observe(p.dom);
}

function seen(entries) {
	for (const { isIntersecting, target } of entries) {
		if (isIntersecting) {
			const p = target._part;
			p.near = true;
			if (far.delete(p)) near.add(p);
		}
	}
	schedule();
}

/** Notes `p` on the component around it, that one on the next, and so on up to one already noted. */
function add(p) {
	parts.add(p);
	ready(p);
	for (let x = p, v = p.vnode; (v = v._parent); ) {
		const c = v._component;
		if (!c) continue;
		x._around = c;
		if (c._inside) return c._inside.add(x);
		c._inside = new Set([x]);
		x = c;
	}
}

function remove(p) {
	parts.delete(p);
	near.delete(p);
	far.delete(p);
	for (let x = p, c; (c = x._around); x = c) {
		x._around = null;
		c._inside.delete(x);
		if (c._inside.size) return;
		c._inside = null;
	}
}

/** Makes a part of what `draw` attaches inside `dom`. */
export function part(vnode, dom, draw, needsCode, settle) {
	const p = (vnode._part = { vnode, dom, draw, settle });
	if (needsCode) {
		p.near = !running || (!STRESS && running.near && onScreen(dom));
		add(p);
		schedule();
	}
}

function onScreen(dom) {
	const { top, bottom, width, height } = dom.getBoundingClientRect();
	return bottom > 0 && top < innerHeight && !!(width || height);
}

/** Drops a part whose element is going away. */
export function drop(p) {
	remove(p);
	if (half == p) {
		half = null;
		freed();
	}
}

/** Attaches a part that is about to be changed. False if its code isn't here. */
export function claim(p) {
	if (p.done) return true;
	attach(p, Infinity);
	if (p.done) return true;
	drop(p);
	return false;
}

/** The parts in `c`. A list, not recursion: the page can be any depth. */
function inside(c) {
	const all = [c];
	for (const x of all) if (x._inside) for (const y of x._inside) all.push(y);
	return all.filter(x => parts.has(x));
}

/** Whether `c` was drawn by the part that is partly attached. */
function unfinished(c) {
	for (let v = half && c._vnode; v; v = v._parent) if (v._part) return v._part == half;
}

/** Keeps `c` for later. If it changes again before then, it is asked about again. */
function hold(list, c) {
	list.add(c);
	c._bits &= ~COMPONENT_DIRTY;
	return false;
}

/** Whether `c` can change now. If not, it is drawn once the parts in it, or around it, are. */
export function clear(c) {
	const now = performance.now() - urgent < 100;
	if (unfinished(c)) {
		if (!now) return hold(half.held, c);
		finish();
	}
	for (let found = true, wait; found; ) {
		found = wait = false;
		for (const p of inside(c)) {
			// Attaching one can take away others.
			if (!parts.has(p)) continue;
			if (now && !p.waiting) {
				attach(p, Infinity);
				found = true;
			} else {
				p.near = wait = true;
				if (far.delete(p)) near.add(p);
			}
		}
		if (!found && wait) {
			schedule();
			return hold(held, c);
		}
	}
	held.delete(c);
	return true;
}

/** For `flushSync`: what is drawn next can't wait. */
export const hurry = () => (urgent = performance.now());

function freed() {
	if (held.size && !next(true)) {
		const now = [...held];
		held.clear();
		now.forEach(again);
	}
}

const log = (p, how, from) =>
	(window.__parts ||= []).push([
		Math.round(from),
		'+' + Math.round(performance.now() - from),
		how,
		p.near ? 'near' : 'rest',
		(p.dom.localName || 'document') + '.' + ('' + p.dom.className).slice(0, 50)
	]);

/** Leaves the running part, done or not. */
function pause() {
	running = null;
	deadline = Infinity;
	options._busy = null;
}

const attach = (p, until) => urgently(() => attachPart(p, until));

function attachPart(p, until) {
	const from = LOG_PARTS && performance.now();
	// Once started, a part goes through to the end: all its own code comes first.
	const wait = !p.steps && p.settle();
	if (wait) {
		p.waiting = true;
		near.delete(p);
		far.delete(p);
		wait.then(() => {
			p.waiting = false;
			if (parts.has(p)) ready(p);
			schedule();
		});
		return;
	}
	running = p;
	deadline = until;
	const end = begin(false);
	try {
		if (!p.steps) {
			p.steps = [];
			p.since = performance.now();
			p.queue = [];
			p.refs = [];
			// Components to change, and those with effects to run, once it is attached.
			p.held = new Set();
			options._busy = p.effects = [];
			p.draw(p);
		} else {
			options._busy = p.effects;
			p.steps.shift()(...p.steps.shift());
		}
		while (p.steps.length && !spent()) p.steps.shift()(...p.steps.shift());
	} catch (e) {
		remove(p);
		p.done = true;
		pause();
		if (half == p) half = null;
		p.held.forEach(again);
		freed();
		throw e;
	} finally {
		end();
	}
	pause();
	if (LOG_PARTS) log(p, p.steps.length ? 'pauses' : 'done', from);
	if (p.steps.length) return void (half = p);
	remove(p);
	p.done = true;
	if (half == p) half = null;
	commitRoot(p.queue.flat(Infinity), p.vnode, p.refs);
	p.held.forEach(again);
	p.queue = p.refs = p.draw = p.held = null;
	freed();
}

/** Finishes the part that is partly attached. */
export function finish() {
	if (half && !running) attach(half, Infinity);
}

function holding(target) {
	for (const p of parts) if (p.dom.contains(target)) return p;
}

function onInput(event) {
	hurry();
	if (running) return;
	// However busy the reader is, a part doesn't take forever.
	if (half && urgent - half.since > 5000) finish();
	const { target, type } = event;
	const all = type == 'keydown' && target == document.body;
	// A part can hold others, so look again after each.
	for (let found = true; found; ) {
		found = false;
		for (const p of parts) {
			if (!p.waiting && (all || p.dom.contains(target))) {
				attach(p, Infinity);
				found = true;
			}
		}
	}
	const button =
		type == 'click' && target.closest && target.closest('button,[role=button]');
	if (button && !(button.form && button.type == 'submit') && holding(button)) {
		event.preventDefault();
		event.stopImmediatePropagation();
		press = button;
	}
}

function replay() {
	if (press && !holding(press)) {
		const button = press;
		press = null;
		if (button.isConnected) button.click();
	}
}

const next = onlyNear => {
	if (half) return half;
	for (const p of near) return p;
	if (!onlyNear) for (const p of far) return p;
};

function work(until, onlyNear) {
	if (running) return;
	let p;
	while ((p = next(onlyNear))) {
		attach(p, until);
		replay();
		if (performance.now() > until) break;
	}
	schedule();
}

// Safari has no requestIdleCallback. And on a slow device, a page that always
// moves is never idle: then this much is done every so often.
const IDLE = 20;
const PATIENCE = { timeout: 300 };
const rest = STRESS
	? fn => setTimeout(fn, Math.max(0, 400 - performance.now()))
	: typeof requestIdleCallback == 'function'
		? fn => requestIdleCallback(fn, PATIENCE)
		: fn => setTimeout(fn, 30);

function schedule() {
	if (running) return;
	if (!parts.size && !half) {
		if (channel) {
			INPUT.forEach(e => removeEventListener(e, onInput, true));
			channel.port1.close();
			channel = null;
			if (eye) eye.disconnect();
		}
		return;
	}
	if (!channel) {
		channel = new MessageChannel();
		channel.port1.onmessage = () => {
			posted = false;
			work(performance.now() + SLICE, performance.now() > idle);
		};
		INPUT.forEach(e => addEventListener(e, onInput, true));
	}
	if (next(performance.now() > idle)) {
		if (!posted) channel.port2.postMessage(0);
		posted = true;
	} else if (!resting && next()) {
		resting = true;
		rest(left => {
			resting = false;
			// Slices, not one long go: input is let in between them.
			idle = performance.now() + (left && !left.didTimeout ? left.timeRemaining() : IDLE);
			work(performance.now() + SLICE);
		});
	}
}

if (LOG_PARTS)
	window.__state = () => ({
		half: half && half.dom.className,
		posted,
		resting,
		parts: [...parts].map(p => `${p.near ? 'near' : 'rest'} ${p.waiting ? 'waiting' : ''} ${p.dom.localName}.${('' + p.dom.className).slice(0, 40)} ${p.dom.isConnected}`),
		held: [...held].map(c => `${c.constructor.name || c.constructor.displayName} ${!!c._parentDom} parts in it ${inside(c).length}`)
	});
