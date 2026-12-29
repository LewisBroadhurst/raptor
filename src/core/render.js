import { EMPTY_OBJ, MODE_HYDRATE, NULL } from './constants';
import { commitRoot, diff } from './diff/index';
import { begin, flush } from './diff/later';
import { createVNode, Fragment } from './create-element';
import { urgently } from './component';
import { settle } from './react-nodes';
import { finish, part } from './slice';
import { slice } from './util';

/**
 * Draws `root` into `parentDom`, over the tree that was there before if any.
 * @param {import('./internal').VNode} root
 * @param {import('./internal').VNode} [old]
 * @param {import('./internal').PreactElement} parentDom
 */
const draw = (root, old, parentDom, commitQueue, isHydrating, refQueue) =>
	diff(
		parentDom,
		root,
		old || EMPTY_OBJ,
		EMPTY_OBJ,
		parentDom.namespaceURI,
		old || !parentDom.firstChild
			? NULL
			: slice.call(parentDom.childNodes).filter(n => n.nodeType != 10),
		commitQueue,
		old ? old._dom : parentDom.documentElement || parentDom.firstChild,
		isHydrating,
		refQueue
	);

/** The element keeps the tree drawn into it as `_children`. */
const rootFor = (vnode, parentDom) =>
	(parentDom._children = createVNode(Fragment, { children: [vnode] }));

/** Renders a vnode into a DOM element. */
export function render(vnode, parentDom) {
	finish();
	const old = parentDom._children;
	const root = rootFor(vnode, parentDom);
	const commitQueue = [],
		refQueue = [];

	urgently(() => {
		const end = begin(old);
		try {
			draw(root, old, parentDom, commitQueue, 0, refQueue);
		} finally {
			flush();
			end();
		}
		// Flush all queued effects
		commitRoot(commitQueue, root, refQueue);
	});

	// The live children are tracked on _children after diffing.
	root.props.children = NULL;
}

/** Attaches a vnode to what the server drew in a DOM element. */
export function hydrate(vnode, parentDom) {
	finish();
	const root = rootFor(vnode, parentDom);
	part(
		root,
		parentDom,
		p => draw(root, NULL, parentDom, p.queue, MODE_HYDRATE, p.refs),
		true,
		() => settle(vnode, true)
	);
}
