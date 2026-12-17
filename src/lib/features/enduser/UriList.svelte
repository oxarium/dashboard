<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import XIcon from '@lucide/svelte/icons/x';
	import { validRedirect } from './labels';

	/**
	 * Addresses the sign-in page may send people to. `fixed` ones come from the platform (the
	 * project's own hostnames) and cannot be removed; the rest is typed in, one at a time.
	 */
	let {
		label,
		urls,
		fixed = [],
		editable,
		newLabel,
		placeholder,
		empty,
		onchange
	}: {
		label: string;
		urls: string[];
		fixed?: string[];
		editable: boolean;
		newLabel: string;
		placeholder: string;
		/** A warning when there is no address at all. */
		empty?: string;
		onchange: (next: string[]) => Promise<unknown>;
	} = $props();

	const id = $props.id();
	let draft = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	let removing = $state<string>();
	let removeOpen = $state(false);

	async function add(event: SubmitEvent) {
		event.preventDefault();
		const url = draft.trim();
		const problem = !url
			? m.field_required()
			: !validRedirect(url)
				? m.enduser_redirect_invalid()
				: urls.includes(url) || fixed.includes(url)
					? m.enduser_redirect_duplicate()
					: undefined;
		if (!form.setFields(problem ? { url: problem } : {})) return;
		await form.run(async () => {
			await onchange([...urls, url]);
			draft = '';
		});
	}
</script>

<Card title={label} flush>
	{#if urls.length + fixed.length === 0}
		{#if empty}
			<div
				class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-warning-subtle px-5 py-2 text-sm last:rounded-b-lg last:border-b-0"
				role="status"
			>
				{empty}
			</div>
		{/if}
	{:else}
		<ul class="rows" aria-label={label}>
			{#each fixed as url, i (i)}
				<li class="row">
					<span class="min-w-0 flex-1 truncate font-mono text-[13px]" data-tooltip={url}>
						{url}
					</span>
					<span class="shrink-0 text-[13px] text-gray-11">{m.enduser_redirect_automatic()}</span>
				</li>
			{/each}
			{#each urls as url, i (i)}
				<li class="row">
					<span class="min-w-0 flex-1 truncate font-mono text-[13px]" data-tooltip={url}>
						{url}
					</span>
					{#if editable}
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={m.enduser_redirect_remove({ url })}
							onclick={() => {
								removing = url;
								removeOpen = true;
							}}
						>
							<XIcon aria-hidden="true" />
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if editable}
		<form
			bind:this={formEl}
			onsubmit={add}
			novalidate
			class={['grid gap-1.5 px-5 py-3', urls.length + fixed.length > 0 && 'border-t border-line']}
		>
			<div class="flex gap-2">
				<Input
					bind:value={draft}
					aria-label={newLabel}
					aria-invalid={form.fields.url ? true : undefined}
					aria-describedby={form.fields.url ? `${id}-error` : undefined}
					{placeholder}
					inputmode="url"
					autocomplete="off"
					autocapitalize="none"
					spellcheck={false}
					maxlength={2000}
					class="font-mono text-[13px]"
					oninput={() => form.clear('url')}
				/>
				<Button type="submit" variant="outline" disabled={form.pending}>
					{m.enduser_redirect_add()}
				</Button>
			</div>
			{#if form.fields.url ?? form.error}
				<p id="{id}-error" class="text-sm text-danger-text" role="alert">
					{form.fields.url ?? form.error}
				</p>
			{/if}
		</form>
	{/if}
</Card>

{#if removing}
	{@const url = removing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.enduser_redirect_remove_title({ url })}
		description={m.enduser_redirect_remove_body()}
		confirmLabel={m.action_remove()}
		onConfirm={() => onchange(urls.filter((u) => u !== url))}
	/>
{/if}
