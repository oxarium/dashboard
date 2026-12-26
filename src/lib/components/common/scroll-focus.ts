/**
 * A box that scrolls can be reached by keyboard (WCAG 2.1.1): while its content is wider or taller
 * than the box, it takes focus and is named as a region, and the arrow keys then scroll it. A box
 * whose content fits stays out of the tab order.
 */
export function scrollFocus(node: HTMLElement, label: string) {
	const check = () => {
		if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1) {
			node.tabIndex = 0;
			node.setAttribute('role', 'region');
			node.setAttribute('aria-label', label);
		} else {
			node.removeAttribute('tabindex');
			node.removeAttribute('role');
			node.removeAttribute('aria-label');
		}
	};
	const observer = new ResizeObserver(check);
	observer.observe(node);
	for (const child of node.children) observer.observe(child);
	check();
	return {
		update(next: string) {
			label = next;
			check();
		},
		destroy() {
			observer.disconnect();
		}
	};
}
