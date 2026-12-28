import { clear } from './slice';
import {
	COMPONENT_DIRTY,
	COMPONENT_FORCE,
	INSERT_VNODE,
	MODE_HYDRATE,
	NULL,
	VNODE_MARKER
} from './constants';
import { Fragment } from './create-element';
import { commitRoot, diff } from './diff/index';
import { begin, flush, move } from './diff/later';
import options from './options';
import { late } from './react-nodes';
import { settleUpdate } from './rehearse';
import { assign } from './util';

/**
 * Base Component class. Provides `setState()` and `forceUpdate()`, which
 * trigger rendering
 * @param {object} props The initial component props
 * @param {object} context The initial context from parent components'
 * getChildContext
 */
export function BaseComponent(props, context) {
	this.props = props;
	this.context = context;
	this._bits = 0;
}

/**
 * Update component state and schedule a re-render.
 * @this {import('./internal').Component}
 * @param {object | ((s: object, p: object) => object)} update A hash of state
 * properties to update with new values or a function that given the current
 * state and props returns a new partial state
 * @param {() => void} [callback] A function to be called once component state is
 * updated
 */
BaseComponent.prototype.setState = function (update, callback) {
	// only clone state when copying to nextState the first time.
	let s = this._nextState;
	if (!s || s == this.state) {
		s = this._nextState = assign({}, this.state);
	}

	if (typeof update == 'function') {
		// Some libraries like `immer` mark the current state as readonly,
		// preventing us from mutating it, so we need to clone it. See #2716
		update = update(assign({}, s), this.props);
	}

	if (update) {
		assign(s, update);
	} else {
		return;
	}

	if (this._vnode) {
		if (callback) {
			this._stateCallbacks.push(callback);
		}
		enqueueRender(this);
	}
};

/**
 * Immediately perform a synchronous re-render of the component
 * @this {import('./internal').Component}
 * @param {() => void} [callback] A function to be called after component is
 * re-rendered
 */
BaseComponent.prototype.forceUpdate = function (callback) {
	if (this._vnode) {
		// Set render mode so that we can differentiate where the render request
		// is coming from. We need this because forceUpdate should never call
		// shouldComponentUpdate
		this._bits |= COMPONENT_FORCE;
		if (callback) this._renderCallbacks.push(callback);
		enqueueRender(this);
	}
};

/**
 * Accepts `props` and `state`, and returns a new Virtual DOM tree to build.
 * Virtual DOM is generally constructed via [JSX](https://jasonformat.com/wtf-is-jsx).
 * @param {object} props Props (eg: JSX attributes) received from parent
 * element/component
 * @param {object} state The component's current state
 * @param {object} context Context object, as returned by the nearest
 * ancestor's `getChildContext()`
 * @returns {ComponentChildren | void}
 */
BaseComponent.prototype.render = Fragment;

// Some libraries like `react-virtualized` explicitly check for this.
BaseComponent.prototype.isReactComponent = true;

/** What React gives a ref on a fragment: where its first element is. */
BaseComponent.prototype.getClientRects = function() {
	const dom = this._vnode && this._vnode._dom;
	return dom && dom.getClientRects ? dom.getClientRects() : [];
};

/**
 * @param {import('./internal').VNode} vnode
 * @param {number | null} [childIndex] Child to start at. When omitted, search
 * the siblings following vnode.
 */
export function getDomSibling(vnode, childIndex) {
	if (childIndex != NULL) {
		let sibling;
		for (; childIndex < vnode._children.length; childIndex++) {
			sibling = vnode._children[childIndex];

			if (sibling && sibling._dom) {
				// _dom is the first DOM node rendered by this subtree.
				return sibling._dom;
			}
		}

		// DOM elements and portals bound the sibling search.
		if (typeof vnode.type != 'function' || vnode.props._parentDom) return NULL;
	}
	return vnode._parent && getDomSibling(vnode._parent, vnode._index + 1);
}

/**
 * The render queue
 * @type {Array<import('./internal').Component>}
 */
const rerenderQueue = [];
// How many of them process() has looked at, and the least depth among those it
// has not sorted since.
let seen = 0,
	top = Infinity;

/*
 * The value of `Component.debounce` must asynchronously invoke the passed in callback. It is
 * important that contributors to Preact can consistently reason about what calls to `setState`, etc.
 * do, and when their effects will be applied. See the links below for some further reading on designing
 * asynchronous APIs.
 * * [Designing APIs for Asynchrony](https://blog.izs.me/2013/08/designing-apis-for-asynchrony)
 * * [Callbacks synchronous and asynchronous](https://blog.ometer.com/2011/07/24/callbacks-synchronous-and-asynchronous/)
 */

// The events React answers before anything else: each is one thing the reader did.
const DISCRETE =
	/^((before)?(input|toggle)|(aux|dbl)?click|(before|after)?blur|(key|mouse|pointer)(down|up)|(pointer|touch)?cancel|touch(start|end)|composition(start|end|update)|drag(start|end)|focus(in|out)?|fullscreen(change|error)|(hash|rate|selection|volume)?change|select(start)?|close|contextmenu|copy|cut|drop|invalid|keypress|paste|pause|play|popstate|reset|seeked|submit|textInput)$/;

/** Whether the browser is telling us of such an event. */
export const isDiscrete = e => !!e && DISCRETE.test(e.type);

let inMicrotask, inTask, processing, urgent, channel;

/** Runs `fn`. What it changes is drawn before the browser paints, or can wait if not `now`. */
export function urgently(fn, now = true) {
	const before = urgent;
	urgent = now;
	try {
		return fn();
	} finally {
		urgent = before;
	}
}

/**
 * Enqueue a rerender of a component. As in React, what an event of the reader's
 * changes is drawn right after it. The rest is drawn in a task, all at once
 * however many updates come before it.
 * @param {import('./internal').Component} c The component to rerender
 */
export function enqueueRender(c) {
	if (!(c._bits & COMPONENT_DIRTY)) {
		c._bits |= COMPONENT_DIRTY;
		rerenderQueue.push(c);
	}
	if (options.debounceRendering) options.debounceRendering(process);
	else if (processing || inMicrotask) return;
	else if (urgent ?? isDiscrete(window.event)) {
		inMicrotask = true;
		queueMicrotask(process);
	} else if (!inTask) {
		inTask = true;
		if (!channel) {
			channel = new MessageChannel();
			channel.port1.onmessage = () => {
				inTask = false;
				process();
			};
		}
		channel.port2.postMessage(0);
	}
}

/** Queues a component whose change had to wait. */
export function again(c) {
	c._bits &= ~COMPONENT_DIRTY;
	if (c._parentDom) enqueueRender(c);
}

/**
 * @param {import('./internal').Component} a
 * @param {import('./internal').Component} b
 */
const depthSort = (a, b) => a._vnode._depth - b._vnode._depth;

/**
 * As in React, everything an update changes is in the page before any of its refs
 * and layout effects run, and those run children first. Readers of a context are
 * queued one by one, so an effect could otherwise see them before they changed.
 */
function commitAll(done) {
	done = done.splice(0).sort((a, b) => b[1]._depth - a[1]._depth);
	const refs = done.flatMap(d => d[2]);
	// A later render of the same update can take off what an earlier one drew.
	const queue = done.flatMap(d => d[0]).filter(c => c._parentDom);
	flush();
	if (done[0]) commitRoot(queue, done[0][1], refs);
}

/** Whether `c` would now show data that isn't here. It changes once that is. */
function waits(c) {
	const wait = late.size && settleUpdate(c);
	if (!wait) return;
	c._bits &= ~COMPONENT_DIRTY;
	wait.then(() => again(c));
	return true;
}

/** Flush the render queue by rerendering all queued components */
function process() {
	inMicrotask = false;
	// Something drawn as the page is attached asked for this at once.
	if (options._busy) return void setTimeout(process);
	const done = [];
	// Updates made by effects this run flushed: they come after, so the browser can
	// draw and answer in between, however long effects go on updating.
	let later = [];
	let flushed = false;
	const end = begin(true);
	const outer = processing;
	processing = true;
	try {
		let c,
			oldVNode,
			newVNode,
			oldDom,
			parentDom,
			commitQueue,
			refQueue;

		while (rerenderQueue.length || done.length) {
			if (!rerenderQueue.length) {
				commitAll(done);
				continue;
			}

			// Passive cleanups of what earlier commits unmounted run before any
			// effect the next render flushes (see #5410).
			if (!done.length && options._flushEffects) {
				const before = rerenderQueue.length;
				options._flushEffects();
				if (flushed) later.push(...rerenderQueue.splice(before));
				flushed = true;
			}

			// Render by (depth, insertion order), also what is added on the way, e.g. when
			// rerendering a provider, so that a single pass handles it all. Sort only when
			// the next one is deeper than a new one: with thousands of providers, sorting
			// each time one adds its readers takes longer than rendering them.
			for (; seen < rerenderQueue.length; seen++) {
				top = Math.min(top, rerenderQueue[seen]._vnode._depth);
			}
			if (seen && rerenderQueue[0]._vnode._depth > top) {
				rerenderQueue.sort(depthSort);
				top = Infinity;
			}

			if ((c = rerenderQueue.shift())) seen--;

			// Re-render the component in place, unless it was unmounted or a
			// cleanup above already flushed the queue.
			if (
				c &&
				c._bits & COMPONENT_DIRTY &&
				(parentDom = c._parentDom) &&
				clear(c) &&
				!waits(c)
			) {
				oldVNode = c._vnode;
				oldDom = oldVNode._dom;
				commitQueue = [];
				refQueue = [];
				newVNode = assign({ constructor: VNODE_MARKER }, oldVNode);
				newVNode._original = oldVNode._original + 1;

				diff(
					parentDom,
					newVNode,
					oldVNode,
					c._globalContext,
					parentDom.namespaceURI,
					oldVNode._flags & MODE_HYDRATE ? [oldDom] : NULL,
					commitQueue,
					oldDom || getDomSibling(oldVNode),
					oldVNode._flags & MODE_HYDRATE,
					refQueue
				);

				newVNode._original = oldVNode._original;
				newVNode._parent._children[newVNode._index] = newVNode;
				if (newVNode._flags & INSERT_VNODE) move(newVNode, parentDom);
				done.push([commitQueue, newVNode, refQueue]);
				oldVNode._parent = oldVNode._dom = NULL;

				// Stop at root boundaries (_parentDom)
				if (newVNode._dom != oldDom) {
					while (
						(newVNode = newVNode._parent) &&
						newVNode._component &&
						!newVNode.props._parentDom
					) {
						// _dom starts nulled, so re-assigning a null child._dom is a no-op and
						// the first truthy _dom stops the walk.
						newVNode._dom = NULL;
						newVNode._children.some(
							child => child && (newVNode._dom = child._dom)
						);
					}
				}
			}
		}
	} finally {
		// Only after a crash: what was drawn before it still has to be shown and told.
		commitAll(done);
		end();
		processing = outer;
		rerenderQueue.push(...later);
		if (rerenderQueue.length) (later.length ? setTimeout : queueMicrotask)(process);
	}
}
