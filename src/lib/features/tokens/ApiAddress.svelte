<script lang="ts">
	import { PUBLIC_API_URL } from '$app/env/public';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { m } from '#lib/paraglide/messages.js';

	/** Where a token is sent: the API's address, ready to copy. */

	const address = $derived(`${(PUBLIC_API_URL || location.origin).replace(/\/$/, '')}/v1`);
</script>

<section
	class="flex flex-wrap items-center gap-x-5 gap-y-3 card px-5 py-3 sm:px-6"
	aria-label={m.tokens_api_address()}
	data-testid="api-address"
>
	<span class="text-sm font-semibold">{m.tokens_api_address()}</span>
	<span
		class="flex h-9 min-w-0 flex-1 basis-64 items-center gap-2 rounded-md border border-line bg-paper/60 pr-1 pl-3 sm:max-w-md"
	>
		<code class="min-w-0 flex-1 truncate font-mono text-[13px]">{address}</code>
		<CopyButton
			value={address}
			variant="ghost"
			size="icon-sm"
			label={m.tokens_api_address_copy()}
		/>
	</span>
</section>
