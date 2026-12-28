import { options, Component } from 'preact';
import {
	hydrationRoot,
	self,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState
} from 'preact/hooks';
import { urgently } from '../core/component';
import { late, settle, readThenable } from '../core/react-nodes';

// Made after React's own shim: use-sync-external-store/src/useSyncExternalStoreShimClient.js
export function useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot) {
	// While attaching, what the server drew with.
	const value = (((hydrationRoot || options._busy) && getServerSnapshot) || getSnapshot)();
	const [, redraw] = useState();
	const shown = useRef({}).current;
	const check = () => {
		if (didSnapshotChange(shown)) redraw({});
	};

	useLayoutEffect(() => {
		shown.value = value;
		shown.getSnapshot = getSnapshot;
		check();
	}, [subscribe, value, getSnapshot]);

	useEffect(() => {
		check();
		// React doesn't put off what a store tells it either.
		return subscribe(() => urgently(check));
	}, [subscribe]);

	return value;
}

function didSnapshotChange(shown) {
	try {
		return !Object.is(shown.value, shown.getSnapshot());
	} catch (error) {
		return true;
	}
}

// Some libraries like `react-virtualized` explicitly check for this.
Component.prototype.isReactComponent = true;

options.event = e => {
	e.persist = () => {};
	e.isPropagationStopped = function isPropagationStopped() {
		return this.cancelBubble;
	};
	e.isDefaultPrevented = function isDefaultPrevented() {
		return this.defaultPrevented;
	};
	return (e.nativeEvent = e);
};

/**
 * Read the value of a Promise (suspending while pending) or a Context.
 * Unlike other hooks, `use` may be called conditionally.
 * @template T
 * @param {(Promise<T> & { status?: string, value?: T, reason?: any }) | import('../../src/internal').PreactContext} resource
 * @returns {T}
 */
export function use(resource) {
	// A Context is a function without a `then`, a thenable has one.
	if (!resource.then) return useContext(resource);
	if (resource.status == 'fulfilled') {
		// A held page change waits for all of the next page.
		const before = late.size;
		const wait = self()._held && settle(resource.value);
		if (wait) throw wait;
		// With something late in it, it is rehearsed before it is drawn.
		if (wait === false && !before) throw Promise.resolve();
	}
	return readThenable(resource);
}

