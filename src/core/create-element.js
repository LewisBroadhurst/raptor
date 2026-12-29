import { NULL, UNDEFINED, VNODE_MARKER } from './constants';
import { ELEMENT, resolveType, toVNode } from './react-nodes';

let vnodeId = 0;

/** As React's: any `children` given take the place of those in `props`. */
export function createElement(type, props, ...children) {
	const normalizedProps = {};
	let key, ref;
	for (const i in props) {
		if (i == 'key') key = props[i];
		else if (i == 'ref' && typeof type != 'function') ref = props[i];
		else normalizedProps[i] = props[i];
	}
	if (children.length)
		normalizedProps.children = children.length > 1 ? children : children[0];

	return createVNode(type, normalizedProps, key, ref);
}

/** As React's: a copy of `el`, which keeps its key and ref unless given others. */
export function cloneElement(el, props, ...children) {
	const { type, key, ref, props: own } =
		el.constructor === VNODE_MARKER ? el : toVNode(el);
	const all = { ...own, key };
	if (ref) all.ref = ref;
	for (const i in props) {
		if (props[i] !== UNDEFINED || (i != 'key' && i != 'ref')) all[i] = props[i];
	}
	return createElement(type, all, ...children);
}

/**
 * Create a VNode (used internally by Preact)
 * @param {import('./internal').VNode["type"]} type The node name or Component
 * Constructor for this virtual node
 * @param {object | string | number | null} props The properties of this virtual node.
 * If this virtual node represents a text node, this is the text of the node (string or number).
 * @param {string | number | null} key The key for this virtual node, used when
 * diffing it against its children
 * @param {import('./internal').VNode["ref"]} ref The ref property that will
 * receive a reference to its created child
 * @returns {import('./internal').VNode}
 */
export function createVNode(type, props, key, ref, original) {
	// V8 seems to be better at detecting type shapes if the object is allocated from the same call site
	// Do not inline into createElement and coerceToVNode!
	/** @type {import('./internal').VNode} */
	if (typeof type != 'string' && typeof type != 'function')
		type = type && resolveType(type);
	const vnode = {
		type,
		props,
		key,
		ref,
		_children: NULL,
		_parent: NULL,
		_depth: 0,
		_dom: NULL,
		_component: NULL,
		constructor: VNODE_MARKER,
		_original: original || ++vnodeId,
		_index: -1,
		_flags: 0,
		$$typeof: ELEMENT
	};

	// A direct copy has all of this already.
	if (!original) {
		if (type && type.prototype && type.prototype.render) classProps(vnode);
		// React 19 keeps `ref` in element.props for every element type, and that's
		// where libraries detecting React 19 read it (e.g. MUI's getReactElementRef).
		// DOM and class vnodes keep theirs on vnode.ref.
		if (vnode.ref && !('ref' in vnode.props)) {
			Object.defineProperty(vnode.props, 'ref', {
				value: vnode.ref,
				configurable: true,
				writable: true
			});
		}
	}

	return vnode;
}

/** A class gets its default props, and its ref is not one of its props. */
function classProps(vnode) {
	const { defaultProps } = vnode.type;
	if (!defaultProps && !('ref' in vnode.props)) return;
	const { ref = vnode.ref, ...props } = vnode.props;
	for (const i in defaultProps)
		if (props[i] === UNDEFINED) props[i] = defaultProps[i];
	vnode.ref = ref;
	vnode.props = props;
}

export function createRef() {
	return { current: NULL };
}

export function Fragment(props) {
	return props.children;
}
