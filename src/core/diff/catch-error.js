import options from '../options';
import {
	COMPONENT_DIRTY,
	COMPONENT_PENDING_ERROR,
	COMPONENT_PROCESSING_EXCEPTION,
	COMPONENT_FORCE,
	MODE_HYDRATE,
	UNDEFINED
} from '../constants';

/** Leaves a component that waits for a promise to its Suspense. False if it has none. */
function suspend(promise, suspended, oldVNode) {
	const c = suspended._component;
	// The effects of this draw are off: the next one sets them up again.
	if (c && c.__hooks) {
		c.__hooks._pendingEffects = c._renderCallbacks = [];
		c.__hooks._list.forEach(hook => (hook._pendingArgs = UNDEFINED));
	}
	const drawLater = () => {
		// It still has its place among its siblings.
		suspended._original = oldVNode._original || 1;
		const retry = () => c._parentDom && c.forceUpdate();
		promise.then(retry, retry);
		return true;
	};

	// A page change that isn't ready: keep the page on screen.
	if (c && c._held && oldVNode && oldVNode._component) {
		c._threw = 1;
		return drawLater();
	}

	for (let vnode = suspended; (vnode = vnode._parent); ) {
		const component = vnode._component;
		if (component && component._childDidSuspend) {
			// A component that suspends before ever committing has no state
			// worth keeping; mounted ones keep their hooks while parked.
			if (oldVNode && !oldVNode._component) c.__hooks = UNDEFINED;
			// Only the root is above it, with nothing to show meanwhile. The page
			// stays, and so does this place: as it was, or empty if it is new.
			if (component.props._isRoot && !(suspended._flags & MODE_HYDRATE))
				return drawLater();
			component._childDidSuspend(promise, suspended);
			return true;
		}
	}
}

/**
 * Find the closest error boundary to a thrown error and call it
 * @param {object} error The thrown value
 * @param {import('../internal').VNode} vnode The vnode that threw the error that was caught (except
 * for unmounting when this parameter is the highest parent that was being
 * unmounted)
 * @param {import('../internal').VNode} [oldVNode]
 */
export function _catchError(error, vnode, oldVNode) {
	if (error && error.then && suspend(error, vnode, oldVNode)) return;

	/** @type {import('../internal').Component} */
	let component,
		/** @type {import('../internal').ComponentType} */
		ctor,
		/** @type {number} */
		handled;

	for (; (vnode = vnode._parent); ) {
		if (
			(component = vnode._component) &&
			(vnode = component._vnode) &&
			!(component._bits & COMPONENT_PROCESSING_EXCEPTION)
		) {
			component._bits |= COMPONENT_FORCE;
			try {
				ctor = component.constructor;

				// `handled` is reassigned before any read on every boundary
				// candidate, so nothing carries over to the next ancestor.
				if ((handled = ctor && ctor.getDerivedStateFromError)) {
					component.setState(ctor.getDerivedStateFromError(error));
				}

				if (component.componentDidCatch) {
					component.componentDidCatch(error, { componentStack: '' });
					handled = 1;
				}

				// This is an error boundary. Mark it as having bailed out, and whether it was mid-hydration.
				if (handled && component._bits & COMPONENT_DIRTY) {
					component._bits |= COMPONENT_PENDING_ERROR;
					options._caught(error, component);
					return;
				}
			} catch (e) {
				error = e;
			}
		}
	}

	throw error;
}
