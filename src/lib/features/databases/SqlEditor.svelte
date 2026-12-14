<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { indent, markRange, newline, outdent, type Edit } from './editor';

	/**
	 * A textarea that behaves like a small code editor: monospace, Tab indents (Shift+Tab
	 * outdents, Esc then Tab leaves the field), Enter keeps the indentation, Ctrl/Cmd+Enter runs.
	 * An error position is marked by a mirror layer behind the text (no markup in the textarea).
	 */
	let {
		value = $bindable(''),
		errorAt = null,
		onrun,
		disabled = false,
		element = $bindable(null),
		describedby,
		flat = false
	}: {
		value?: string;
		/** String offset of the error, or null. */
		errorAt?: number | null;
		onrun: () => void;
		disabled?: boolean;
		element?: HTMLTextAreaElement | null;
		describedby?: string;
		/** No frame of its own: the editor runs to the edges of what holds it. */
		flat?: boolean;
	} = $props();

	let mirror = $state<HTMLPreElement | null>(null);
	// After Esc, Tab moves focus as usual until the next edit (keyboard users are never trapped).
	let tabMovesFocus = $state(false);

	const mark = $derived(errorAt === null ? null : markRange(value, errorAt));
	// The mirror's text, split around the mark. A trailing space keeps a final empty line as tall as
	// the textarea's.
	const parts = $derived({
		before: mark ? value.slice(0, mark.start) : value,
		marked: mark ? value.slice(mark.start, mark.end) || ' ' : '',
		after: mark ? value.slice(mark.end) : '',
		tail: value.endsWith('\n') || value === '' ? ' ' : ''
	});

	function apply(edit: Edit) {
		const area = element;
		if (!area) return;
		const before = area.value;
		// Replace only the part that changed, through the browser, so that undo keeps working.
		let head = 0;
		while (head < before.length && head < edit.text.length && before[head] === edit.text[head]) {
			head++;
		}
		let tail = 0;
		while (
			tail < before.length - head &&
			tail < edit.text.length - head &&
			before[before.length - 1 - tail] === edit.text[edit.text.length - 1 - tail]
		) {
			tail++;
		}
		area.setSelectionRange(head, before.length - tail);
		const inserted = edit.text.slice(head, edit.text.length - tail);
		const done = inserted
			? document.execCommand('insertText', false, inserted)
			: document.execCommand('delete');
		if (!done || area.value !== edit.text) {
			area.value = edit.text;
			area.dispatchEvent(new Event('input', { bubbles: true }));
		}
		area.setSelectionRange(edit.start, edit.end);
	}

	function onkeydown(event: KeyboardEvent) {
		const area = event.currentTarget as HTMLTextAreaElement;
		const { selectionStart: start, selectionEnd: end } = area;
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			onrun();
			return;
		}
		if (event.key === 'Escape') {
			tabMovesFocus = true;
			return;
		}
		if (
			event.key === 'Tab' &&
			!tabMovesFocus &&
			!event.altKey &&
			!event.ctrlKey &&
			!event.metaKey
		) {
			event.preventDefault();
			apply(event.shiftKey ? outdent(area.value, start, end) : indent(area.value, start, end));
			return;
		}
		if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing) {
			event.preventDefault();
			apply(newline(area.value, start, end));
			return;
		}
		if (event.key !== 'Tab' && event.key !== 'Shift') tabMovesFocus = false;
	}

	function syncScroll() {
		if (!mirror || !element) return;
		mirror.scrollTop = element.scrollTop;
		mirror.scrollLeft = element.scrollLeft;
	}

	// Same box for both layers, so the mark sits exactly under the text.
	const box = $derived(
		cn(
			'col-start-1 row-start-1 min-h-40 w-full resize-y overflow-auto font-mono text-[13px] leading-5 whitespace-pre [tab-size:2]',
			flat ? 'px-4 py-3 focus-visible:ring-inset' : 'rounded-xl border px-3 py-2.5'
		)
	);
</script>

<div class="grid">
	<pre
		bind:this={mirror}
		aria-hidden="true"
		class="{box} pointer-events-none border-transparent bg-surface text-transparent">{parts.before}{#if mark}<mark
				class="rounded-sm bg-danger-subtle text-transparent underline decoration-danger decoration-wavy underline-offset-4"
				>{parts.marked}</mark
			>{parts.after}{/if}{parts.tail}</pre>
	<textarea
		bind:this={element}
		bind:value
		{disabled}
		wrap="off"
		spellcheck={false}
		autocapitalize="off"
		autocomplete="off"
		aria-label={m.sql_editor_label()}
		aria-describedby={describedby}
		aria-invalid={mark ? true : undefined}
		placeholder="SELECT …"
		class="{box} relative border-line-strong bg-transparent text-foreground caret-foreground outline-none placeholder:text-placeholder focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
		rows={8}
		{onkeydown}
		onscroll={syncScroll}
		oninput={syncScroll}></textarea>
</div>
