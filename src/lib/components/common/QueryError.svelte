<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { describeError } from '#lib/api/errors.js';
	import { m } from '#lib/paraglide/messages.js';

	let { error, retry }: { error: unknown; retry?: () => void } = $props();
</script>

<div
	role="alert"
	class="notice notice-danger flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-danger-text"
>
	<span class="min-w-0 flex-1">{describeError(error)}</span>
	{#if retry}
		<Button size="sm" variant="outline" onclick={retry}>{m.action_retry()}</Button>
	{/if}
</div>
