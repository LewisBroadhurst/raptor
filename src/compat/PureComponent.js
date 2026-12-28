import { Component } from 'preact';
import { shallowDiffers } from './util';

/** A class that only updates when its props or state have changed. */
export function PureComponent(props, context) {
	Component.call(this, props, context);
}
PureComponent.prototype = new Component();
// Some third-party libraries check if this property is present
PureComponent.prototype.isPureReactComponent = true;
PureComponent.prototype.shouldComponentUpdate = function (props, state) {
	return shallowDiffers(this.props, props) || shallowDiffers(this.state, state);
};
