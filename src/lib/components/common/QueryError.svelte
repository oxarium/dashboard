<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { describeError } from '#lib/api/errors.js';
	import { m } from '#lib/paraglide/messages.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';

	let { error, retry }: { error: unknown; retry?: () => void } = $props();
</script>

<div
	role="alert"
	class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-danger/30 bg-danger-subtle px-3.5 py-2.5 text-sm text-danger-text"
>
	<CircleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
	<span class="min-w-0 flex-1">{describeError(error)}</span>
	{#if retry}
		<Button size="sm" variant="outline" onclick={retry}>{m.action_retry()}</Button>
	{/if}
</div>
