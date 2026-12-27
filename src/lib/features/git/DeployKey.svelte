<script lang="ts">
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { pagesOf } from './address';
	import type { GitLink } from './api';

	/** The public half of a link's key, and the way to the page where the repository takes it. */
	let { git }: { git: GitLink } = $props();

	const pages = $derived(pagesOf(git.url));
</script>

{#if git.public_key}
	<div class="grid gap-3" data-testid="deploy-key">
		<p class="text-sm">{m.git_key_add()}</p>
		<SecretValue value={git.public_key} label={m.git_key()} />
		{#if pages}
			<div>
				<Button
					variant="outline"
					size="sm"
					href={pages.keys}
					target="_blank"
					rel="noopener noreferrer"
				>
					{m.git_open_host({ host: pages.label })}
					<ExternalLinkIcon aria-hidden="true" />
				</Button>
			</div>
		{/if}
	</div>
{/if}
