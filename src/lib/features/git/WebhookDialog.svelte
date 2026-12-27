<script lang="ts">
	import QueryError from '#lib/components/common/QueryError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { pagesOf } from './address';
	import { newWebhookSecret, type GitLink } from './api';

	/**
	 * What the repository's host has to know so that each push deploys. The server shows a secret
	 * once, so opening this makes a new one: whoever has one in use confirms that first.
	 */
	let {
		open = $bindable(false),
		projectId,
		git
	}: { open?: boolean; projectId: string; git: GitLink } = $props();

	const pages = $derived(pagesOf(git.url));
	let made = $state<{ url: string; secret: string }>();
	let failure = $state<unknown>();
	async function make() {
		failure = undefined;
		try {
			made = await newWebhookSecret(projectId);
		} catch (error) {
			failure = error;
		}
	}
	$effect(() => {
		if (open) void make();
		else made = undefined;
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<div class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.git_webhook_title()}</Dialog.Title>
				<Dialog.Description>{m.git_webhook_how()}</Dialog.Description>
			</Dialog.Header>
			{#if failure}
				<QueryError error={failure} retry={make} />
			{:else if !made}
				<div class="grid gap-3" aria-busy="true">
					<Skeleton class="h-14" /><Skeleton class="h-14" />
				</div>
			{:else}
				<div class="grid gap-1.5" data-testid="webhook-url">
					<Label>{m.git_webhook_url()}</Label>
					<SecretValue value={made.url} label={m.git_webhook_url()} />
				</div>
				<div class="grid gap-1.5" data-testid="webhook-secret">
					<Label>{m.git_webhook_secret()}</Label>
					<SecretValue value={made.secret} label={m.git_webhook_secret()} />
				</div>
			{/if}
			<Dialog.Footer>
				{#if pages}
					<Button
						variant="outline"
						class="sm:mr-auto"
						href={pages.hooks}
						target="_blank"
						rel="noopener noreferrer"
					>
						{m.git_open_host({ host: pages.label })}
						<ExternalLinkIcon aria-hidden="true" />
					</Button>
				{/if}
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props}>{m.action_done()}</Button>
					{/snippet}
				</Dialog.Close>
			</Dialog.Footer>
		</div>
	</Dialog.Content>
</Dialog.Root>
