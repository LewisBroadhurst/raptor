import { NULL, SVG_NAMESPACE } from '../constants';
import { isDiscrete, urgently } from '../component';

// Per-instance unique key for the event clock stamp. Each Preact copy on the
// page gets its own Symbol so that stamps on shared event objects can never
// collide across instances.
let EVENT_DISPATCHED = Symbol();

// Styles whose numbers are no lengths. Its first branch is for `--custom` ones.
const NO_UNIT =
	/^(-|f[lo].*[^se]$|g.{5,}[^ps]$|z|o[pr]|(W.{5})?[lL]i.*(t|mp)$|an|(bo|s).{4}Im|sca|m.{6}[ds]|ta|c.*[st]$|wido|ini|asp|fill|st)/;

function setStyle(style, key, value) {
	if (value == NULL) value = '';
	else if (typeof value == 'number' && !NO_UNIT.test(key)) value += 'px';
	if (key[0] == '-') {
		style.setProperty(key, value);
	} else {
		style[key] = value;
	}
}

// Attributes React names in one word and SVG with dashes. Of all the names React
// knows, these and no others match.
const DASHED =
	/^(accent|align|arabic|baseline|cap|clip(?!PathU)|color|dominant|enable|fill|flood|font|glyph(?!R)|horiz|image(?!S)|letter|lighting|marker(?!H|W|U)|mask(?!C|U)|over|paint|pointer|render|shape|sto|str|text(?!L)|trans|un|v(?!i)|w|x(?!C|l|m))[a-z]*[A-Z]/;

// Set as attributes, not as properties of the element. The default of `tabIndex`
// in browsers is `-1`, and an empty string is cast to `0` instead.
const ATTRIBUTES = new Set(
	'width height href list form tabIndex download rowSpan colSpan role popover translate'.split(' ')
);

// Events by another name than React's.
const EVENTS = { doubleclick: 'dblclick', focus: 'focusin', blur: 'focusout' };

const usesInput = el =>
	/^(input|textarea)$/.test(el.localName) && el.type != 'file';

// A checkbox or radio changes at the click, before React reports input.
// Use the native input event for both so a click on an already selected
// radio does nothing. Read the target's current type, even on a parent form.
function inputListeners(input, change, capture) {
	function handleInput(e) {
		const box = e.target.localName == 'input' && /^(checkbox|radio)$/.test(e.target.type);
		const first = box ? change : input;
		const last = box ? input : change;
		if (this._listeners[first]) eventProxies[first].call(this, e);
		if (this._listeners[last]) eventProxies[last].call(this, e);
	}

	return dom => {
		const active = dom._listeners[input] || dom._listeners[change];
		dom[active ? 'addEventListener' : 'removeEventListener']('input', handleInput, capture);
	};
}

const bubbleInput = inputListeners('onInput', 'onChange', false);
const captureInput = inputListeners('onInputCapture', 'onChangeCapture', true);

const CAPTURE_REGEX = /(PointerCapture)$|Capture$/i;

// As in React, these can't stop a scroll, so the browser starts one without
// waiting for the page's code.
const PASSIVE = /^on(Wheel|Touch(Start|Move))$/;

// A logical clock to solve issues like https://github.com/preactjs/preact/issues/3927.
// When the DOM performs an event it leaves micro-ticks in between bubbling up which means that
// an event can trigger on a newly reated DOM-node while the event bubbles up.
//
// Originally inspired by Vue
// (https://github.com/vuejs/core/blob/caeb8a68811a1b0f79/packages/runtime-dom/src/modules/events.ts#L90-L101),
// but modified to use a logical clock instead of Date.now() in case event handlers get attached
// and events get dispatched during the same millisecond.
//
// The clock is incremented after each new event dispatch. This allows 1 000 000 new events
// per second for over 280 years before the value reaches Number.MAX_SAFE_INTEGER (2**53 - 1).
let eventClock = 0;

/**
 * Set a property value on a DOM node
 * @param {import('../internal').PreactElement} dom The DOM node to modify
 * @param {string} name The name of the property to set
 * @param {*} value The value to set the property to
 * @param {*} oldValue The old value the property had
 * @param {string} namespace Whether or not this DOM node is an SVG node or not
 */
export function setProperty(dom, name, value, oldValue, namespace) {
	if (name == 'style') {
		const { style } = dom;
		// What was in the page already.
		if (typeof oldValue == 'string') style.cssText = oldValue = '';
		for (name in oldValue) {
			if (!(value && name in value)) setStyle(style, name);
		}
		for (name in value) {
			if (!oldValue || value[name] !== oldValue[name]) {
				setStyle(style, name, value[name]);
			}
		}
	}
	// Benchmark for comparison: https://esbench.com/bench/574c954bdb965b9a00965ac6
	else if (name[0] == 'o' && name[1] == 'n') {
		if (typeof value != 'function') value = NULL;

		// Handlers are keyed by prop name and every prop name gets its own proxy,
		// so swapping one (e.g. an inline arrow function on every render) is a
		// single store. The event name is only derived to attach or remove it.
		(dom._listeners || (dom._listeners = {}))[name] = value;

		if (!value || typeof oldValue != 'function') {
			const proxy =
				eventProxies[name] || (eventProxies[name] = createEventProxy(name));
			// The attach time belongs to the listener, not to the handler: one
			// function can back several listeners that were attached at different
			// times.
			(dom._attached || (dom._attached = {}))[name] = eventClock;
			let useCapture = name != (name = name.replace(CAPTURE_REGEX, '$1'));
			if (PASSIVE.test(name))
				useCapture = { capture: useCapture, passive: true };

			if (name == 'onInput' || name == 'onChange') {
				(useCapture ? captureInput : bubbleInput)(dom);
				if (name == 'onInput') return;
			}

			// Infer correct casing for DOM built-in events: `onClick` -> `click`.
			// Only names starting with an uppercase letter are lowercased, so
			// camelCase custom events keep their casing: `onionChange` -> `ionChange`.
			name = name.slice(2);
			if (name[0] < 'a') name = name.toLowerCase();

			name = EVENTS[name] || name;

			const change = value ? 'addEventListener' : 'removeEventListener';
			dom[change](name, proxy, useCapture);
		}
	} else if (typeof value == 'function' && /^(form)?action$/i.test(name)) {
		// Run on submit, by react.js. The server wrote its own address and name
		// here, for a form sent before this was attached.
		dom.removeAttribute(name);
		if (/^\$ACTION/.test(dom.getAttribute('name'))) dom.removeAttribute('name');
	} else if (!name.startsWith('suppress')) {
		if (name == 'className') name = 'class';
		if (namespace == SVG_NAMESPACE) {
			// xlink:href was removed from SVG and isn't needed.
			name = name.replace(/xlink(H|:h)/, 'h');
		} else if (!ATTRIBUTES.has(name) && name in dom) {
			try {
				dom[name] = value == NULL ? '' : value;
				return;
			} catch (e) {}
		}

		// aria- and data- attributes have no boolean representation.
		// A `false` value is different from the attribute not being
		// present, so we can't remove it. For non-boolean aria
		// attributes we could treat false as a removal, but the
		// amount of exceptions would cost too many bytes. On top of
		// that other frameworks generally stringify `false`.

		if (!/-/.test(dom.localName) && DASHED.test(name))
			name = name.replace(/[A-Z0-9]/g, '-$&').toLowerCase();

		// Never serialize functions as attribute values.
		if (typeof value == 'function') return;
		if (value != NULL && (value !== false || name[4] == '-')) {
			dom.setAttribute(name, value === true && /^(popover|download)$/.test(name) ? '' : value);
		} else {
			dom.removeAttribute(name);
		}
	}
}

/** Adds what React's own events have to one of the browser's. */
const asReacts = e => {
	e.persist = () => {};
	e.isPropagationStopped = () => e.cancelBubble;
	e.isDefaultPrevented = () => e.defaultPrevented;
	return (e.nativeEvent = e);
};

/**
 * Create an event proxy function.
 * @param {string} name The prop name the handler is stored under.
 * @private
 */
function createEventProxy(name) {
	/**
	 * Proxy an event to hooked event handlers
	 * @param {import('../internal').PreactEvent} e The event object from the browser
	 * @private
	 */
	return function (e) {
		let eventHandler = this._listeners;
		if (eventHandler) {
			eventHandler = eventHandler[name];
			if (e[EVENT_DISPATCHED] == NULL) {
				e[EVENT_DISPATCHED] = eventClock++;

				// When `e[EVENT_DISPATCHED]` is smaller than the time when the targeted event
				// listener was attached we know we have bubbled up to an element that was added
				// during patching the DOM.
			} else if (e[EVENT_DISPATCHED] < this._attached[name]) {
				return;
			}
			if (/^onChange/.test(name) && e.type == (usesInput(e.target) ? 'change' : 'input'))
				return;
			// Nothing in a shadow root is told of by `window.event`.
			return urgently(
				() => eventHandler(asReacts(e)),
				isDiscrete(e)
			);
		}
	};
}

/** @type {Record<string, (e: Event) => any>} */
const eventProxies = {};
