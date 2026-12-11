<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { describeError } from '#lib/api/errors.js';
	import { m } from '#lib/paraglide/messages.js';

	let { error, retry }: { error: unknown; retry?: () => void } = $props();
</script>

<div
	role="alert"
	class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-sm text-danger-text"
>
	<span>{describeError(error)}</span>
	{#if retry}
		<Button size="sm" variant="outline" onclick={retry}>{m.action_retry()}</Button>
	{/if}
</div>
