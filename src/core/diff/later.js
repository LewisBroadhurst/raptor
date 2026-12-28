import { INSERT_VNODE, NULL } from '../constants';
import { isComment, isOnly } from '../util';

// React takes every snapshot (getSnapshotBeforeUpdate) before it changes the
// page. Drawing here changes the page as it goes, so a row that measures itself
// would see what earlier rows did, and lay the page out again for each row.
// So once a component that takes snapshots is drawn, updates only note what they
// change in the page, and all of it is done when everything is drawn.
let snapshots, changes, controls, moved;

/** A component that takes snapshots was made: from the next update on, wait. */
export const watch = () => (snapshots = true);

/** Starts an update, or with `false` attaching to the server's page. Returns how to go back. */
export function begin(update) {
	const was = [changes, controls, moved];
	[changes, controls, moved] = update && snapshots ? [[], [], new Map()] : [];
	return () => ([changes, controls, moved] = was);
}

/** Whether changes to `dom` wait. What isn't in the page yet has no place to measure. */
export const waits = dom => changes && dom.isConnected;

/** `fn`, or if changes to `dom` wait, a stand-in that calls it later. */
export const defer = (dom, fn, last) =>
	waits(dom)
		? (...args) => void (last ? controls : changes).push(() => fn(...args))
		: fn;

/** Notes that a child goes into, or moves within, `parentDom`. */
export function move(vnode, parentDom) {
	if (!moved) return;
	vnode._flags |= INSERT_VNODE;
	moved.set(vnode, parentDom);
}

/** One change the browser refuses (a bad attribute name) must not stop the others. */
const run = fn => {
	try {
		fn();
	} catch (e) {
		setTimeout(() => {
			throw e;
		});
	}
};

/** Does all that waited. The values of fields come last, after their options. */
export function flush() {
	if (!changes) return;
	const [first, last, places] = [changes, controls, moved];
	begin(true);
	first.forEach(run);
	const hosts = new Map();
	places.forEach((parentDom, vnode) => {
		// Drawn again since, or taken off: what replaced it was noted itself.
		if (!vnode._parent) return;
		do vnode = vnode._parent;
		while (
			vnode._parent &&
			typeof vnode.type == 'function' &&
			!vnode.props._parentDom
		);
		hosts.set(vnode, parentDom);
	});
	hosts.forEach((parentDom, vnode) => {
		if (vnode._dom || vnode._parent) placeAll(vnode, parentDom, NULL);
	});
	last.forEach(run);
}

/** Puts the children in their place, last one first: what follows is already in its own. */
function placeAll(vnode, parentDom, next, moving) {
	const children = vnode._children || [];
	for (let i = children.length; i--; ) {
		if (children[i]) next = place(children[i], parentDom, next, moving);
	}
	return next;
}

/** Returns the first node of `vnode` in `parentDom`, or `next` if it has none. */
function place(vnode, parentDom, next, moving) {
	const dom = vnode._dom;
	moving |= vnode._flags & INSERT_VNODE;
	vnode._flags &= ~INSERT_VNODE;
	if (typeof vnode.type == 'function') {
		if (vnode.props._parentDom) return next;
		const first = placeAll(vnode, parentDom, next, moving);
		if (first != next) return first;
	} else if (moving && dom && !(isOnly(vnode.type) && dom.parentNode)) {
		let after = dom.nextSibling;
		while (after != next && isComment(after)) after = after.nextSibling;
		if (dom.parentNode != parentDom || after != next) {
			// moveBefore keeps focus, iframes and animations, where there is one.
			if (dom.isConnected && parentDom.moveBefore) {
				parentDom.moveBefore(dom, next);
			} else parentDom.insertBefore(dom, next);
		}
	}
	// A part still waiting for its code has only its marker.
	return dom && dom.parentNode == parentDom ? dom : next;
}
