<script lang="ts">
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import DownloadIcon from '@lucide/svelte/icons/download';

	let { codes }: { codes: string[] } = $props();
	const text = $derived(codes.join('\n') + '\n');

	function download() {
		const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'recovery-codes.txt';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
</script>

<div class="grid gap-3">
	<ol
		class="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border bg-gray-2 px-4 py-3 font-mono text-[13px] select-all"
	>
		{#each codes as code (code)}
			<li>{code}</li>
		{/each}
	</ol>
	<p class="text-sm text-warning-text">{m.mfa_recovery_once()}</p>
	<div class="flex gap-2">
		<CopyButton value={text} />
		<Button variant="outline" size="sm" onclick={download}>
			<DownloadIcon aria-hidden="true" />
			{m.action_download()}
		</Button>
	</div>
</div>
