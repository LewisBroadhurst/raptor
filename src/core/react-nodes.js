// Turns what Next's Flight client hands over (React elements, lazy chunks and
// built-in symbols) into vnodes, and waits for the parts still downloading.
import { BaseComponent } from './component';
import options from './options';
import { createElement, createVNode, Fragment } from './create-element';
import { SVG_NAMESPACE, VNODE_MARKER } from './constants';

export const ELEMENT = Symbol.for('react.transitional.element');
const LAZY = Symbol.for('react.lazy');
const REACT_FRAGMENT = Symbol.for('react.fragment');

/** Filled in by compat: Suspense and Activity live above core. */
export const builtins = {};

const lazyTypes = new WeakMap();
const lazyNodes = new WeakSet();
const converted = new WeakMap();

/** The props of what came in the page's data, not drawn by a component. */
export const fromServer = new WeakSet();

export const isLazy = x => x.$$typeof === LAZY;
export const read = lazy => lazy._init(lazy._payload);

/** Whether a component has a Suspense above it, besides the root's own. */
export function hasBoundary(c) {
	for (let v = c._vnode; (v = v._parent); )
		if (v.type == builtins['react.suspense'] && !v.props._isRoot) return true;
}

function LazyNode(props) {
	if (!this._alone) {
		try {
			return read(props.l);
		} catch (e) {
			if (!e || !e.then || props.alone || options._busy || hasBoundary(this))
				throw e;
			// Nothing foresaw this: only this place stays empty, not the page.
			this._alone = true;
		}
	}
	return createVNode(builtins['react.suspense'], {
		fallback: null,
		children: createVNode(LazyNode, { l: props.l, alone: true })
	});
}

/** A promise's value, or throws: itself while pending, its error if it failed. */
export function readThenable(p) {
	if (p.status == 'fulfilled') return p.value;
	if (p.status == 'rejected') throw p.reason;
	if (!p.status) {
		p.status = 'pending';
		p.then(
			value => {
				p.status = 'fulfilled';
				p.value = value;
			},
			reason => {
				p.status = 'rejected';
				p.reason = reason;
			}
		);
	}
	throw p;
}

function Awaited(props) {
	return readThenable(props.p);
}

export function resolveType(type) {
	if (typeof type == 'symbol') return builtins[type.description] || Fragment;
	if (type && typeof type == 'object' && isLazy(type)) {
		let wrapper = lazyTypes.get(type);
		if (!wrapper) {
			wrapper = props => createElement((wrapper._real = read(type)), props);
			wrapper._peek = () => {
				try {
					wrapper._real = read(type);
				} catch (e) {}
			};
			lazyTypes.set(type, wrapper);
		}
		return wrapper;
	}
	return type;
}

/** Page data fetched again wraps the same component afresh: keep its state. */
export const sameType = (a, b) => a == b || !!(a && b && a._real && a._real == loaded(b));

function loaded(wrapper) {
	if (!wrapper._real && wrapper._peek) wrapper._peek();
	return wrapper._real;
}

export function toVNode(el) {
	let vnode = converted.get(el);
	if (!vnode) {
		vnode = createElement(
			resolveType(el.type),
			el.key == null ? el.props : { ...el.props, key: el.key }
		);
		converted.set(el, vnode);
		fromServer.add(vnode.props);
	}
	return vnode;
}

export function coerce(child, namespace) {
	while (child.constructor !== VNODE_MARKER) {
		if (child.$$typeof === ELEMENT) child = toVNode(child);
		else if (isLazy(child)) {
			// Once drawn through LazyNode it stays there, or it would remount.
			if (!lazyNodes.has(child)) {
				try {
					child = read(child);
					if (child == null || typeof child != 'object' || Array.isArray(child))
						return child;
					continue;
				} catch (e) {
					lazyNodes.add(child);
				}
			}
			return createVNode(LazyNode, { l: child });
		} else if (child.then) return createVNode(Awaited, { p: child });
		else if (child[Symbol.iterator]) return Array.from(child);
		else return child;
	}
	return typeof child.type == 'string' &&
		namespace != SVG_NAMESPACE &&
		isHoistable(child.type, child.props)
		? createVNode(Hoist, { t: child.type, p: child.props }, child.key)
		: child;
}

const still = new WeakSet();

/** Whether anything in here needs code: a component, or data still coming. */
export function needsCode(x) {
	if (!x || typeof x != 'object' || still.has(x)) return typeof x == 'function';
	const top = x;
	if (isLazy(x)) {
		try {
			x = read(x);
		} catch (e) {
			return true;
		}
		if (needsCode(x)) return true;
	} else if (Array.isArray(x)) {
		if (x.some(needsCode)) return true;
	} else if (x.$$typeof === ELEMENT) {
		const { type, props } = x;
		if (typeof type != 'string' && type !== REACT_FRAGMENT) return true;
		if (isHoistable(type, props)) return true;
		for (const k in props) {
			if (k == 'children' ? needsCode(props[k]) : typeof props[k] == 'function')
				return true;
		}
	} else return true;
	still.add(top);
	return false;
}

/** Nodes in the body that belong to something drawn beside <html>. */
export const besideHtml = new WeakSet();

export function ToBody(props) {
	return props.children;
}

/** A promise's value if it has one yet, else the promise joins `pending`. */
function awaited(x, pending) {
	if (!x || !x.then) return x;
	try {
		return readThenable(x);
	} catch (e) {
		if (e === x) pending.push(x);
	}
}

const settledAll = new WeakSet();
const settledOwn = new WeakSet();

/** An element from the server that is attached as a part of its own. */
export const isPart = type =>
	typeof type == 'string' && !/^(html|head|body)$/.test(type);

export const ALL = 1;
const NOTE = 2;

/** Data that is only in a component's props, and still on its way. */
export const late = new Set();

/** Once it is here, there can be more in it. */
function noteLate(lazy, p) {
	if (late.has(p)) return;
	late.add(p);
	const done = () => {
		late.delete(p);
		settle(lazy, true, NOTE);
	};
	p.then(done, done);
}

/** When all of these are here, or failed. */
export const arrived = promises =>
	Promise.all(promises.map(p => new Promise(r => p.then(r, r))));

/**
 * Everything under `root` that is still on its way and has no Suspense
 * boundary of its own, as one promise, or undefined when it is all here.
 * It is false when all that is missing is `late`: only a draw can tell whether
 * the component it is given to shows it. `how`: ALL waits for that as well, and
 * NOTE only makes a note of what is late.
 */
export function settle(root, own, how) {
	const settled = own ? settledOwn : settledAll;
	const pending = [];
	const seen = new Set();
	const stack = [root];
	const given = [];
	let isLate = how == NOTE;
	let found;
	const wait = (lazy, isCode) => {
		try {
			stack.push(read(lazy));
		} catch (e) {
			if (!e || !e.then) return;
			if (how == NOTE || (isLate && !isCode)) noteLate(lazy, (found = e));
			else pending.push(e);
		}
	};
	while (stack.length || given.length) {
		if (!stack.length) isLate = stack.push(given.pop());
		const x = stack.pop();
		if (!x || typeof x != 'object' || settled.has(x) || seen.has(x)) continue;
		seen.add(x);
		if (Array.isArray(x)) {
			for (const y of x) if (y && typeof y == 'object') stack.push(y);
		} else if (isLazy(x)) wait(x);
		else if (x.$$typeof === ELEMENT) {
			const { type } = x;
			if (type && isLazy(type)) wait(type, true);
			if (own && !isLate && isPart(type)) {
				const { children, ...rest } = x.props;
				stack.push(rest);
			} else if (resolveType(type) !== builtins['react.suspense'])
				(how != ALL && type && !/^s/.test(typeof type) ? given : stack).push(x.props);
		} else if (x instanceof Map) {
			for (const y of x.values()) stack.push(y);
		} else if (x.then) {
			// A promise passed as a prop is the page's to wait for.
			if (x === root) stack.push(awaited(x, pending));
		} else {
			const proto = Object.getPrototypeOf(x);
			if (!proto || proto === Object.prototype) {
				for (const k in x) {
					// The router's data for a segment: the prefetched copy shows first,
					// so without one the full copy has to be here.
					if (k == 'rsc') stack.push(x.prefetchRsc || awaited(x.rsc, pending));
					else if (!k.startsWith('prefetch')) stack.push(x[k]);
				}
			}
		}
	}
	if (pending.length) return arrived(pending);
	if (found) return false;
	seen.forEach(x => settled.add(x));
}

function isHoistable(type, p) {
	if (type == 'title' || type == 'meta') return !p.itemProp;
	if (type == 'link')
		return (
			p.rel &&
			p.href &&
			!p.itemProp &&
			!p.onLoad &&
			!p.onError &&
			(p.rel != 'stylesheet' || p.precedence)
		);
	if (type == 'style') return p.href && p.precedence;
	return type == 'script' && p.async && p.src && !p.onLoad && !p.onError;
}

const ATTR = {
	httpEquiv: 'http-equiv',
	precedence: 'data-precedence',
	className: 'class'
};
const claimed = new WeakSet();

const attrsOf = p => {
	const out = {};
	for (const k in p) {
		const v = p[k];
		if (
			k != 'children' &&
			v != null &&
			v !== false &&
			typeof v != 'object' &&
			typeof v != 'function'
		)
			out[ATTR[k] || k.toLowerCase()] = v === true ? '' : '' + v;
	}
	return out;
};

/** Finds the tag the server already put in the page, or adds it to the head. */
export function ensure(type, attrs, shared) {
	for (const el of document.querySelectorAll(type)) {
		if (
			(shared || !claimed.has(el)) &&
			el.namespaceURI != SVG_NAMESPACE &&
			(shared ? ['rel', 'href', 'src', 'as'] : Object.keys(attrs)).every(
				k => attrs[k] == null || el.getAttribute(k) == attrs[k]
			)
		)
			return el;
	}
	const el = document.createElement(type);
	for (const k in attrs) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
	document.head.appendChild(el);
	return el;
}

function Hoist() {}
Hoist.prototype = new BaseComponent();
Hoist.prototype.render = () => null;
Hoist.prototype.componentDidMount = function () {
	const { t, p } = this.props;
	const attrs = attrsOf(p);
	const shared = t == 'script' || t == 'style' || p.rel == 'stylesheet';
	const el = ensure(t, attrs, shared);
	if (t == 'title' || t == 'style') {
		const text = [].concat(p.children).join('');
		if (el.textContent != text) el.textContent = text;
	}
	if (!shared) claimed.add((this.el = el));
};
Hoist.prototype.componentWillUnmount = function () {
	if (this.el) this.el.remove();
	this.el = null;
};
Hoist.prototype.componentDidUpdate = function (prev) {
	const a = attrsOf(this.props.p);
	const b = attrsOf(prev.p);
	if (
		'' + this.props.p.children != '' + prev.p.children ||
		JSON.stringify(a) != JSON.stringify(b)
	) {
		this.componentWillUnmount();
		this.componentDidMount();
	}
};
