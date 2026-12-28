import { enqueueRender } from './component';
import { COMPONENT_FORCE } from './constants';

export let i = 0;

export function createContext(defaultValue) {
	function Context(props) {
		if (!this._readers) {
			/** @type {Set<import('./internal').Component>} */
			const subs = (this._readers = new Set());

			this.shouldComponentUpdate = function (_props) {
				// @ts-expect-error even
				if (this.props.value != _props.value) {
					subs.forEach(c => {
						c._bits |= COMPONENT_FORCE;
						enqueueRender(c);
					});
				}
			};

			this.sub = c => {
				if (c._rehearsed) return;
				subs.add(c);
				let old = c.componentWillUnmount;
				c.componentWillUnmount = () => {
					subs.delete(c);
					if (old) old.call(c);
				};
			};
		}

		return props.children;
	}

	Context._id = '__cC' + i++;
	Context._defaultValue = defaultValue;

	/** @type {import('./internal').FunctionComponent} */
	Context.Consumer = (props, contextValue) => {
		return props.children(contextValue);
	};

	Context.Provider = Context.Consumer.contextType = Context;

	return Context;
}

/** What a class gets as `this.context`, as in React: one context's value, or nothing. */
export function contextOf({ contextType }, contexts) {
	if (!contextType) return {};
	const provider = contexts[contextType._id];
	return provider ? provider.props.value : contextType._defaultValue;
}
