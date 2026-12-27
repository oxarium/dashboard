<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { AddonVariable } from './api';

	/** What the project's variables will be called, each with its value, and the way to other names. */
	let {
		gives,
		onrename
	}: { gives: readonly Pick<AddonVariable, 'key' | 'text'>[]; onrename: () => unknown } = $props();

	const uid = $props.id();
</script>

<section class="grid gap-1" aria-labelledby="{uid}-title">
	<div class="flex items-center justify-between gap-3">
		<h3 id="{uid}-title" class="text-sm font-medium">{m.nav_variables()}</h3>
		<Button type="button" size="sm" variant="ghost" class="-mr-2.5" onclick={onrename}>
			{m.addon_rename()}
		</Button>
	</div>
	<dl
		class="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1.5 font-mono text-xs"
	>
		{#each gives as one (one.key)}
			<dt class="truncate">{one.key}</dt>
			<dd class="truncate text-gray-11">{one.text}</dd>
		{/each}
	</dl>
</section>
