/** Keeps a box that grows at its end, until somebody scrolls up in it to read. */
export function followEnd(node: HTMLElement) {
	let following = true;
	const end = () => {
		if (following) node.scrollTop = node.scrollHeight;
	};
	const onscroll = () => {
		following = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
	};
	const watch = new MutationObserver(end);
	watch.observe(node, { childList: true, subtree: true });
	node.addEventListener('scroll', onscroll, { passive: true });
	end();
	return {
		destroy() {
			watch.disconnect();
			node.removeEventListener('scroll', onscroll);
		}
	};
}
