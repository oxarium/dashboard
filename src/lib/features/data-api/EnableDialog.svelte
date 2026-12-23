<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { dataApiObjectsQuery, updateDataApi, type DataApi, type DataApiObject } from './api';
	import { CLOSED_REASON, OBJECT_STATE, isUnprotected, objectStateText } from './labels';

	/**
	 * Before the switch: what it opens to the internet, read from production's database. Tables
	 * without row level security stay closed, and say why. Switching on asks for a recent sign-in
	 * (the API layer does that); a server too old for it says so here.
	 *
	 * When production already has tables with RLS, the project says once whether its own server
	 * (`DATABASE_URL`) skips it: nothing is chosen for it, because either wrong answer hurts (the
	 * app's pages go empty, or customers' rows mix).
	 */
	let {
		open = $bindable(false),
		projectId,
		api,
		onenabled
	}: {
		open?: boolean;
		projectId: string;
		api: DataApi;
		onenabled: (next: DataApi) => void;
	} = $props();

	const production = $derived(
		api.environments.find((env) => env.kind === 'production' && env.database_id) ??
			api.environments.find((env) => env.database_id)
	);
	const objects = createQuery(() => ({
		...dataApiObjectsQuery(projectId, production?.environment_id ?? ''),
		enabled: open && Boolean(production)
	}));
	const groups = $derived.by(() => {
		const all = objects.data?.data ?? [];
		return (['open', 'no_policy', 'closed'] as const)
			.map((state) => ({ state, items: all.filter((o) => o.state === state) }))
			.filter((group) => group.items.length > 0);
	});
	/** Names shown of what opens before "Show N more". */
	const FIRST = 8;
	let expanded = $state<Partial<Record<DataApiObject['state'], boolean>>>({});
	/**
	 * Closed for a reason the project can fix (RLS off, its grants taken away): the tables people
	 * will miss in their app, so they are listed without unfolding; the rest behind "Show N more".
	 */
	const fixable = (o: DataApiObject) => o.reason === 'rls_off' || o.reason === 'revoked';
	const name = (o: DataApiObject) =>
		`${o.schema}.${o.name}${o.kind === 'function' ? `(${o.signature ?? ''})` : ''}`;

	const ask = $derived(api.server_bypasses_rls === null && (objects.data?.rls_tables ?? 0) > 0);
	let server = $state<boolean>();
	let serverMissing = $state(false);
	$effect(() => {
		if (!open) return;
		server = undefined;
		serverMissing = false;
		expanded = {};
	});
	const SERVER = [
		{ value: true, label: m.data_api_server_skips, risk: m.data_api_server_skips_risk },
		{ value: false, label: m.data_api_server_obeys, risk: m.data_api_server_obeys_risk }
	];

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	async function enable(event: SubmitEvent) {
		event.preventDefault();
		if (ask && server === undefined) {
			serverMissing = true;
			formEl?.querySelector<HTMLInputElement>('input[name="server-bypasses-rls"]')?.focus();
			return;
		}
		// A server too old for the Data API answers `data_api_not_ready`; its copy names the fix.
		await form.run(async () => {
			onenabled(
				await updateDataApi(projectId, api, {
					enabled: true,
					...(ask && server !== undefined ? { server_bypasses_rls: server } : {})
				})
			);
			open = false;
			toast.success(m.data_api_turned_on());
		});
	}
</script>

{#snippet list(items: DataApiObject[])}
	<ul class="grid gap-1 text-[13px]">
		{#each items as item (name(item))}
			<li class="flex items-baseline gap-3">
				<span class="min-w-0 flex-1 truncate font-mono" title={name(item)}>{name(item)}</span>
				{#if isUnprotected(item)}
					<span class="shrink-0 text-red">{objectStateText(item)}</span>
				{:else if item.reason}
					<span class="shrink-0 text-gray-11">{CLOSED_REASON[item.reason]()}</span>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-xl">
		<form bind:this={formEl} class="grid gap-4" onsubmit={enable} novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.data_api_turn_on_title()}</Dialog.Title>
				<Dialog.Description>
					{production
						? m.data_api_turn_on_body({ env: production.name })
						: m.data_api_no_database()}
				</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if production}
				{#if objects.isPending}
					<RowsSkeleton rows={4} columns={2} />
				{:else if objects.isError}
					<QueryError error={objects.error} retry={() => objects.refetch()} />
				{:else}
					<!-- No inner scroll: a list here must never look complete when it is not. The dialog
					     scrolls, its buttons stay. What opens shows its first names and the count of the
					     rest; what stays closed is one line until opened. -->
					<div class="grid gap-4" data-testid="data-api-preview">
						{#each groups as group (group.state)}
							{@const word = OBJECT_STATE[group.state]}
							{@const missed = group.items.filter(fixable)}
							{#if group.state === 'closed' && missed.length > 0}
								{@const all = [...missed, ...group.items.filter((o) => !fixable(o))]}
								{@const shown = expanded.closed ? all : missed.slice(0, FIRST)}
								<section
									aria-labelledby="data-api-group-closed"
									class="grid gap-1.5"
									data-testid="data-api-group-closed"
								>
									<h3
										id="data-api-group-closed"
										class="flex items-center gap-2 text-sm font-medium"
									>
										<span class={word.dot} aria-hidden="true"></span>
										{word.label()}
										<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
									</h3>
									{@render list(shown)}
									{#if shown.length < all.length}
										<Button
											variant="link"
											size="sm"
											class="justify-self-start"
											onclick={() => (expanded.closed = true)}
										>
											{m.data_api_show_more({ count: all.length - shown.length })}
										</Button>
									{/if}
								</section>
							{:else if group.state === 'closed'}
								<details class="group grid gap-1.5" data-testid="data-api-group-closed">
									<summary
										class="flex cursor-pointer items-center gap-2 text-sm font-medium select-none"
									>
										<span class={word.dot} aria-hidden="true"></span>
										{word.label()}
										<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
										<!-- It opens: the chevron says so, and turns when open. -->
										<ChevronDownIcon
											class="size-4 text-gray-10 transition-transform group-open:rotate-180"
											aria-hidden="true"
										/>
									</summary>
									{@render list(group.items)}
								</details>
							{:else}
								{@const shown = expanded[group.state] ? group.items : group.items.slice(0, FIRST)}
								<section aria-labelledby="data-api-group-{group.state}" class="grid gap-1.5">
									<h3
										id="data-api-group-{group.state}"
										class="flex items-center gap-2 text-sm font-medium"
									>
										<span class={word.dot} aria-hidden="true"></span>
										{word.label()}
										<span class="font-normal text-gray-11 tabular-nums">{group.items.length}</span>
									</h3>
									{@render list(shown)}
									{#if shown.length < group.items.length}
										<Button
											variant="link"
											size="sm"
											class="justify-self-start"
											onclick={() => (expanded[group.state] = true)}
										>
											{m.data_api_show_more({ count: group.items.length - shown.length })}
										</Button>
									{/if}
								</section>
							{/if}
						{/each}
					</div>
					{#if ask || form.fields.server_bypasses_rls}
						{@const problem = serverMissing
							? m.data_api_server_required()
							: form.fields.server_bypasses_rls}
						<fieldset
							class="grid gap-2 border-t border-line pt-4"
							aria-describedby={problem ? 'server-bypasses-rls-error' : undefined}
							data-testid="data-api-server"
						>
							<legend class="mb-2 text-sm font-medium">{m.data_api_server_question()}</legend>
							{#each SERVER as option (option.value)}
								<label
									class={cn(
										'grid cursor-pointer gap-0.5 rounded-lg border px-3 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring',
										server === option.value ? 'border-accent-line bg-accent-subtle' : 'border-line'
									)}
								>
									<input
										type="radio"
										name="server-bypasses-rls"
										class="sr-only"
										required
										checked={server === option.value}
										onchange={() => {
											server = option.value;
											serverMissing = false;
										}}
									/>
									<!-- The check, not the tint alone, says which is chosen (forced colours drop the tint). -->
									<span
										class={cn(
											'flex items-center justify-between gap-2 font-medium',
											server === option.value && 'text-accent-text'
										)}
									>
										{option.label()}
										<CheckIcon
											class={cn('size-4 shrink-0', server !== option.value && 'invisible')}
											aria-hidden="true"
										/>
									</span>
									<span class="text-[13px] text-gray-11">{option.risk()}</span>
								</label>
							{/each}
							{#if problem}
								<p id="server-bypasses-rls-error" class="text-[13px] text-danger-text" role="alert">
									{problem}
								</p>
							{/if}
						</fieldset>
					{/if}
				{/if}
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					data-testid="data-api-confirm"
					disabled={form.pending || !objects.isSuccess}
				>
					{form.pending ? m.state_working() : m.data_api_turn_on()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
