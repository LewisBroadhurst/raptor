// Runs the components an update would draw, without touching the page, to see
// whether they show data that is still on its way. React can throw away what it
// has half drawn, and here a draw changes the page as it goes: so it is only
// started once everything it shows is here. Data nobody draws holds up nothing,
// such as what is in a closed drawer.
import { BaseComponent } from './component';
import {
	COMPONENT_DIRTY,
	COMPONENT_FORCE,
	MODE_HYDRATE,
	VNODE_MARKER
} from './constants';
import { Fragment } from './create-element';
import { doRender } from './diff/index';
import options from './options';
import {
	arrived,
	builtins,
	coerce,
	fromServer,
	hasBoundary,
	isLazy,
	isPart,
	late,
	read,
	sameType,
	settle
} from './react-nodes';
import { assign, isArray } from './util';

let reached, seen, hydrating;

function run(fn, isHydrating) {
	const before = [reached, seen, hydrating];
	reached = new Set();
	seen = new Set();
	hydrating = isHydrating;
	fn();
	const all = reached;
	[reached, seen, hydrating] = before;
	if (all.size) return arrived([...all]);
}

/** What has to be here before `children` can attach to what the server drew. */
export function settleDrawn(children, context) {
	const wait = settle(children, true);
	return wait === false ? run(() => visitAll(children, null, context), true) : wait;
}

/** What has to be here before `c` can change. */
export function settleUpdate(c) {
	// A boundary shows its fallback, unless this is a transition.
	if (c._held || !hasBoundary(c))
		return run(() => visit(c._vnode, c._vnode, c._globalContext, true));
}

function visitAll(children, old, context) {
	const used = new Set();
	let next = 0;
	let keyed;
	for (let child of isArray(children) ? children : [children]) {
		try {
			while (child && child.constructor !== VNODE_MARKER && isLazy(child))
				child = read(child);
		} catch (e) {
			if (e && e.then) reached.add(e);
			next++;
			continue;
		}
		if (child && typeof child == 'object' && !isArray(child)) child = coerce(child);
		if (isArray(child)) child = { type: Fragment, props: { children: child } };
		if (!child || !child.props) {
			next++;
			continue;
		}
		const { key, type } = child;
		const same = o =>
			o && !used.has(o) && o.key == key && sameType(o.type, type);
		let was = old && old[next];
		if (old && !same(was)) {
			if (key != null && !keyed)
				keyed = new Map(old.map(o => (o ? [o.key, o] : [])));
			was = key == null ? old.find(same) : keyed.get(key);
			if (!same(was)) was = null;
		}
		if (was) {
			used.add(was);
			next = was._index;
		}
		next++;
		visit(child, was, context);
	}
}

/** As React does: a class can have private fields, so no stand-in will do. */
function drawClass(real, c) {
	const { props, state, context } = real;
	assign(real, { props: c.props, state: c.state, context: c.context });
	try {
		return real.render(c.props, c.state, c.context);
	} finally {
		assign(real, { props, state, context });
	}
}

function visit(vnode, old, context, force) {
	const { type, props } = vnode;
	const real = old && old._component;
	if (!force && real) force = real._bits & (COMPONENT_DIRTY | COMPONENT_FORCE);
	if (!force && old && vnode._original && vnode._original == old._original) return;
	if (typeof type != 'function') {
		// Its own part of the page, which waits for its own data.
		if (hydrating && fromServer.has(props) && isPart(type)) return;
		if (type && !props.dangerouslySetInnerHTML)
			visitAll(props.children, old && old._children, context);
		return;
	}
	if (type == builtins['react.suspense']) return;

	let c, drawn;
	const isClass = type.prototype && type.prototype.render;
	try {
		const provider = type.contextType && context[type.contextType._id];
		const value = type.contextType
			? provider
				? provider.props.value
				: type.contextType._defaultValue
			: context;
		if (real) {
			if (
				!(force && (real._bits & COMPONENT_FORCE || vnode == old)) &&
				!type._id &&
				real.props.ref == props.ref &&
				real.shouldComponentUpdate &&
				real.shouldComponentUpdate(props, real._nextState, value) === false
			)
				return;
			seen.add(real);
			// A stand-in: what it sets on itself is thrown away.
			c = assign(Object.create(Object.getPrototypeOf(real)), real);
			c._parentDom = c._held = null;
			c.state = real._nextState || real.state;
			if (real.__hooks)
				c.__hooks = {
					_list: real.__hooks._list.map(h =>
						h._component ? { ...h, _component: c } : { ...h }
					),
					_pendingEffects: []
				};
		} else if (isClass) c = new type(props, value);
		else {
			c = new BaseComponent(props, value);
			c.constructor = type;
			c.render = doRender;
		}
		c._rehearsed = true;
		c._mask = ['', 0];
		c._renderCallbacks = [];
		c._stateCallbacks = [];
		c._globalContext = context;
		c.context = value;
		c.props = props;
		c._nextState = c.state || {};
		if (type.getDerivedStateFromProps)
			c._nextState = assign(
				{},
				c._nextState,
				type.getDerivedStateFromProps(props, c._nextState)
			);
		c._vnode = assign({}, vnode, {
			_component: c,
			_parent: null,
			_flags: hydrating ? MODE_HYDRATE : 0
		});
		let remaining = isClass ? 1 : 25;
		do {
			c._bits = 0;
			options._render(c._vnode);
			c.state = c._nextState;
			drawn = isClass && real ? drawClass(real, c) : c.render(props, c.state, value);
		} while (c._bits & COMPONENT_DIRTY && --remaining);
	} catch (e) {
		// Any other error is for the real draw to report.
		if (late.has(e)) reached.add(e);
		drawn = null;
	}
	if (!c || !c._vnode) return;
	if (c.__hooks) c.__hooks._pendingEffects = [];
	options.diffed(c._vnode);
	if (c.getChildContext) context = assign({}, context, c.getChildContext());
	if (type._id) context[type._id] = c;
	if (drawn && drawn.type === Fragment && drawn.key == null)
		drawn = drawn.props.children;
	visitAll(drawn, real && old._children, context);
	// Those who read a context change with it, wherever they are.
	if (real && type._id && real.props.value != props.value)
		real._readers.forEach(r => {
			if (!seen.has(r) && r._vnode)
				visit(r._vnode, r._vnode, { ...r._globalContext, [type._id]: c }, true);
		});
}
