<script lang="ts" module>
	/**
	 * More rows the server has: the pager's Next fetches them when the last page is reached.
	 * `total`: the server's count of every row, when it gives one. Header, pager and pages then say
	 * the same number; without it the pager names the page only.
	 */
	export type More = { has: boolean; loading: boolean; load: () => unknown; total?: number };
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { COUNT_CAP, countLabel, formatNumber } from '#lib/i18n/format.js';
	import { scrollFocus } from '#lib/components/common/scroll-focus.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

	let {
		more,
		perPage = 25,
		children
	}: {
		more?: More;
		/** Rows per page at first (one of the pager's sizes); the reader can change it. */
		perPage?: 10 | 25 | 50 | 100;
		children: Snippet;
	} = $props();

	let box = $state<HTMLDivElement | null>(null);
	// The wrapped table is its direct content, there from the first render.
	const ref = $derived(box?.querySelector('table') ?? null);

	// Every table says where you are in it, even on one page (owner): "Showing 1–3 of 3", rows per
	// page, the page, and the way to the pages before and after. The rows are the body's own, so
	// no caller has to count them.
	const SIZES = [10, 25, 50, 100];
	// svelte-ignore state_referenced_locally
	let size = $state<number>(perPage);
	let page = $state(0);
	// Rows in the body: the ones loaded so far.
	let rows = $state(0);
	// Bumped on every change of the body: rows replaced one for one (a refetch with new keys, a
	// capped list that gained one and lost one) keep the count but must be paged again.
	let changes = $state(0);
	let waiting = $state(false);

	$effect(() => {
		const table = ref;
		if (!table) return;
		const count = () => {
			rows = [...table.tBodies].reduce((sum, body) => sum + body.rows.length, 0);
			// Read untracked: the effect that counts must not depend on what it bumps.
			untrack(() => (changes += 1));
		};
		count();
		const watch = new MutationObserver(count);
		watch.observe(table, { childList: true, subtree: true });
		return () => watch.disconnect();
	});

	// Every row there is: the server's count, or the loaded ones when nothing more waits. `null`:
	// unknown, so no "of N" is made up.
	// Past the server's cap the pages are not known, only that there are more than it says.
	const capped = $derived(typeof more?.total === 'number' && more.total > COUNT_CAP);
	const total = $derived<number | null>(
		typeof more?.total === 'number' && !capped
			? Math.max(more.total, rows)
			: more?.has || capped
				? null
				: rows
	);
	const loaded = $derived(Math.max(1, Math.ceil(rows / size)));
	const pages = $derived(total === null ? null : Math.max(1, Math.ceil(total / size)));
	// Rows that arrive or leave keep the page in range.
	$effect(() => {
		if (page > loaded - 1) page = loaded - 1;
	});
	// After "Next" asked the server for more, step forward once they are here.
	$effect(() => {
		if (waiting && !more?.loading && rows > (page + 1) * size) {
			waiting = false;
			page += 1;
		}
	});

	$effect(() => {
		const table = ref;
		if (!table) return;
		void rows;
		void changes;
		const from = page * size;
		let i = 0;
		for (const body of table.tBodies)
			for (const row of body.rows) {
				row.hidden = i < from || i >= from + size;
				i += 1;
			}
	});

	const from = $derived(rows === 0 ? 0 : page * size + 1);
	const to = $derived(Math.min(rows, (page + 1) * size));
	const canNext = $derived(page < loaded - 1 || Boolean(more?.has));
	const count = $derived(
		capped
			? countLabel(more?.total ?? 0)
			: total === null
				? `${formatNumber(rows)}+`
				: formatNumber(total)
	);

	function next() {
		if (page < loaded - 1) page += 1;
		else if (more?.has && !more.loading) {
			waiting = true;
			void more.load();
		}
	}

	const step =
		'inline-flex size-8 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
</script>

<!-- The footer fits the card it is in, on one line: below 40rem the words beside the select are
     for screen readers only and the count is short; below 26rem the page number goes (the count
     and the arrows still say where you are). -->
<div data-pager class="@container/pager">
	<!-- A table wider than its card scrolls here; then the keyboard reaches it too (scrollFocus). -->
	<div
		class="w-full overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
		bind:this={box}
		use:scrollFocus={m.table_scroll_region()}
	>
		{@render children()}
	</div>
	<div
		class="flex min-h-12 items-center gap-x-4 border-t border-line px-5 py-2 text-[13px] whitespace-nowrap text-gray-11 @min-[40rem]/pager:gap-x-6"
		data-slot="table-pager"
		data-testid="table-pager"
	>
		<p class="tabular-nums" aria-live="polite">
			<span class="@max-[40rem]/pager:hidden">
				{m.table_showing({ from: formatNumber(from), to: formatNumber(to), total: count })}
			</span>
			<span class="@min-[40rem]/pager:hidden">
				{m.table_showing_short({ from: formatNumber(from), to: formatNumber(to), total: count })}
			</span>
		</p>
		<label class="flex items-center gap-2">
			<span class="@max-[40rem]/pager:sr-only">{m.table_rows_per_page()}</span>
			<select
				class="h-8 rounded-md border border-input bg-sheet px-2 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
				value={size}
				onchange={(event) => {
					size = Number(event.currentTarget.value);
					page = 0;
				}}
			>
				{#each SIZES as option (option)}<option value={option}>{option}</option>{/each}
			</select>
		</label>
		<div class="ml-auto flex items-center gap-1">
			<span class="mr-2 tabular-nums @max-[26rem]/pager:hidden">
				{#if pages === null}
					{m.table_page({ page: formatNumber(page + 1) })}
				{:else}
					{m.table_page_of({ page: formatNumber(page + 1), pages: formatNumber(pages) })}
				{/if}
			</span>
			<button
				type="button"
				class={step}
				aria-label={m.table_prev()}
				disabled={page === 0}
				onclick={() => (page -= 1)}
			>
				<ChevronLeftIcon class="size-4" aria-hidden="true" />
			</button>
			<button
				type="button"
				class={step}
				aria-label={m.table_next()}
				disabled={!canNext || Boolean(more?.loading)}
				onclick={next}
			>
				<ChevronRightIcon class="size-4" aria-hidden="true" />
			</button>
		</div>
	</div>
</div>
