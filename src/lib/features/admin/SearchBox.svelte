<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Input } from '#lib/components/ui/input/index.js';
	import { withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';

	/** Search on the list it acts on; the text lives in the URL (`q`) with the other filters. */
	let { label, path }: { label: string; path: ResolvedPathname } = $props();

	let value = $state(page.url.searchParams.get('q') ?? '');
	let timer: ReturnType<typeof setTimeout> | undefined;

	function oninput() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const query = Object.fromEntries(page.url.searchParams);
			delete query.q;
			if (value.trim()) query.q = value.trim();
			void goto(withQuery(path, query), { replace: true, reset: false });
		}, 250);
	}
</script>

<Input
	type="search"
	aria-label={label}
	placeholder={label}
	bind:value
	{oninput}
	class="h-8 w-full sm:w-64"
/>
