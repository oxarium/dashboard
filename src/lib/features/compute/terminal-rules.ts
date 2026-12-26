/**
 * xterm.js writes its rules into `<style>` elements, and the console's policy (`style-src 'self'`)
 * lets none of those work. While `open` runs, what it asks for puts the text into a constructed
 * stylesheet instead: only a script of ours can make one, so the policy allows it and stays as it
 * is. Answers the function that takes the rules away again.
 */
export function withConstructedRules(open: () => void): () => void {
	const sheets: CSSStyleSheet[] = [];
	const create = document.createElement.bind(document);
	const stand = () => {
		const sheet = new CSSStyleSheet();
		sheets.push(sheet);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		const element = create('span');
		element.hidden = true;
		Object.defineProperty(element, 'textContent', {
			set: (rules: string) => sheet.replaceSync(rules)
		});
		return element;
	};
	document.createElement = ((name: string, options?: ElementCreationOptions) =>
		name === 'style' ? stand() : create(name, options)) as typeof document.createElement;
	try {
		open();
	} finally {
		// The one of the prototype shows again.
		Reflect.deleteProperty(document, 'createElement');
	}
	return () => {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
			(sheet) => !sheets.includes(sheet)
		);
	};
}
