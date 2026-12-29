export const assign = Object.assign;

/**
 * Check if two objects have a different shape
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
export function shallowDiffers(a, b) {
	for (let i in a) if (a[i] !== b[i]) return true;
	for (let i in b) if (!(i in a)) return true;
	return false;
}
