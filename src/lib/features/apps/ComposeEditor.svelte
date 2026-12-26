<script lang="ts">
	import { indent, newline, outdent, type Edit } from '#lib/features/databases/editor.js';
	import { lineRange } from './model';

	/**
	 * A file as text, with its line numbers: Tab indents (Shift+Tab outdents, Esc then Tab leaves
	 * the field), Enter keeps the indentation. A line that something was found on has its number
	 * marked; `show(line)` goes there. The page scrolls down, long lines scroll sideways.
	 */
	let {
		value = $bindable(''),
		marked = [],
		label,
		placeholder,
		describedby
	}: {
		value?: string;
		marked?: readonly number[];
		label: string;
		placeholder?: string;
		describedby?: string;
	} = $props();

	const LINE = 20;
	/** A pasted file is read whole, a new one still has room to write. */
	const MIN_LINES = 18;

	let area = $state<HTMLTextAreaElement | null>(null);
	let scroller = $state<HTMLDivElement | null>(null);
	// After Esc, Tab moves focus as usual until the next edit (keyboard users are never trapped).
	let tabMovesFocus = false;

	const lines = $derived(value.split('\n').length);
	const marks = $derived(new Set(marked));

	export function show(line: number): void {
		if (!area || !scroller) return;
		const { start, end } = lineRange(value, line);
		area.focus({ preventScroll: true });
		area.setSelectionRange(start, end);
		area.scrollLeft = 0;
		scroller.scrollTo({ top: Math.max(0, (line - 5) * LINE) });
		scroller.scrollIntoView({ block: 'nearest' });
	}

	function apply(edit: Edit) {
		const field = area;
		if (!field) return;
		const before = field.value;
		// Only the part that changed is replaced, through the browser, so that undo keeps working.
		let head = 0;
		while (head < before.length && head < edit.text.length && before[head] === edit.text[head])
			head++;
		let tail = 0;
		while (
			tail < before.length - head &&
			tail < edit.text.length - head &&
			before[before.length - 1 - tail] === edit.text[edit.text.length - 1 - tail]
		)
			tail++;
		field.setSelectionRange(head, before.length - tail);
		const inserted = edit.text.slice(head, edit.text.length - tail);
		const done = inserted
			? document.execCommand('insertText', false, inserted)
			: document.execCommand('delete');
		if (!done || field.value !== edit.text) {
			field.value = edit.text;
			field.dispatchEvent(new Event('input', { bubbles: true }));
		}
		field.setSelectionRange(edit.start, edit.end);
	}

	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		const { value: text, selectionStart: start, selectionEnd: end } = event.currentTarget;
		if (event.key === 'Escape') {
			tabMovesFocus = true;
			return;
		}
		const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
		if (event.key === 'Tab' && plain && !tabMovesFocus) {
			event.preventDefault();
			apply(event.shiftKey ? outdent(text, start, end) : indent(text, start, end));
		} else if (event.key === 'Enter' && plain && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			apply(newline(text, start, end));
		}
		if (event.key !== 'Tab' && event.key !== 'Shift') tabMovesFocus = false;
	}
</script>

<div
	bind:this={scroller}
	class="grid max-h-[36rem] grid-cols-[auto_minmax(0,1fr)] overflow-y-auto font-mono text-[13px] leading-5 focus-within:outline-3 focus-within:-outline-offset-3 focus-within:outline-ring/50"
>
	<div
		aria-hidden="true"
		class="border-r border-line bg-gray-2 py-3 pr-3 pl-4 text-right text-gray-9 tabular-nums select-none"
	>
		{#each { length: Math.max(lines, MIN_LINES) }, i (i)}
			<div class={['h-5', marks.has(i + 1) && 'font-semibold text-danger-text']}>
				{i < lines ? i + 1 : ''}
			</div>
		{/each}
	</div>
	<textarea
		bind:this={area}
		bind:value
		wrap="off"
		rows={Math.max(lines, MIN_LINES) + 1}
		spellcheck={false}
		autocapitalize="off"
		autocomplete="off"
		aria-label={label}
		aria-describedby={describedby}
		aria-invalid={marked.length > 0 ? true : undefined}
		{placeholder}
		class="block w-full resize-none overflow-x-auto overflow-y-hidden bg-transparent px-4 py-3 whitespace-pre [tab-size:2] text-foreground caret-foreground outline-none placeholder:text-placeholder"
		{onkeydown}></textarea>
</div>
