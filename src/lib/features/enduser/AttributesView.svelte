<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { notOnServer } from '#lib/api/errors.js';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { queryClient } from '#lib/api/query-client.js';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { attributesQuery, authKeys, deleteAttribute, type Attribute } from './api';
	import AttributeDialog from './AttributeDialog.svelte';
	import { ATTRIBUTE_TYPE, SCOPE, valueLabel, WRITABLE } from './labels';
	import { rulesText } from './values';
	import { keepsWriters, writersText } from './writers';
	import { projectNamesQuery } from '#lib/features/projects/api.js';

	/** Extra fields kept on each user. `adding` opens the dialog (the page header owns the button). */
	let { projectId, adding = $bindable(false) }: { projectId: string; adding?: boolean } = $props();

	const shell = useShell();
	// A project's own attributes are a developer's; the workspace's, seen by every project, an admin's.
	const mayDefine = $derived(shell.can('developer'));
	const mayChange = (attribute: Attribute) =>
		attribute.scope === 'workspace' ? shell.can('admin') : mayDefine;
	const attributes = createQuery(() => attributesQuery(projectId));
	// Shared attributes name the projects that write them; an older control plane sends no list.
	const withWriters = $derived(
		(attributes.data ?? []).some((a) => a.scope === 'workspace' && Array.isArray(a.writers))
	);
	const projectNames = createQuery(() => ({
		...projectNamesQuery(shell.workspace?.id ?? ''),
		enabled: withWriters && Boolean(shell.workspace)
	}));
	const names = $derived(projectNames.data ?? new Map<string, string>());

	let editing = $state<Attribute>();
	let dialogOpen = $state(false);
	// The page header's button asks for a new one.
	$effect(() => {
		if (!adding) return;
		adding = false;
		editing = undefined;
		dialogOpen = true;
	});

	let removing = $state<Attribute>();
	let removeOpen = $state(false);
	async function remove(attribute: Attribute, typed: string) {
		await deleteAttribute(attribute.id, typed);
		void queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });
		toast.success(m.enduser_attr_deleted({ name: attribute.name }));
	}

	// A table inside a card: its first and last cells keep the card's padding.
</script>

<Card
	title={m.enduser_tab_attributes()}
	count={attributes.data?.length ? formatNumber(attributes.data.length) : undefined}
	flush
>
	{#if attributes.isPending}
		<div class="p-5"><RowsSkeleton rows={3} columns={4} /></div>
	{:else if attributes.isError}
		<div class="p-5">
			{#if notOnServer(attributes.error)}
				<WaitingForBackend name={m.enduser_tab_attributes()} />
			{:else}
				<QueryError error={attributes.error} retry={() => attributes.refetch()} />
			{/if}
		</div>
	{:else if attributes.data.length === 0}
		<div class="px-5 py-2">
			<EmptyState title={m.enduser_attr_empty()} note={m.enduser_attr_empty_note()}>
				{#snippet action()}
					{#if mayDefine}
						<Button onclick={() => (adding = true)}>{m.enduser_attr_add()}</Button>
					{/if}
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<Table.Root class={IN_CARD}>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head>{m.field_type()}</Table.Head>
					<Table.Head class="hidden xl:table-cell">{m.enduser_attr_limits()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.enduser_attr_default()}</Table.Head>
					<Table.Head class="hidden sm:table-cell">{m.enduser_attr_scope()}</Table.Head>
					<Table.Head class="hidden lg:table-cell">{m.enduser_attr_writable()}</Table.Head>
					{#if withWriters}
						<Table.Head class="hidden lg:table-cell">{m.enduser_attr_written_by()}</Table.Head>
					{/if}
					<Table.Head class="hidden text-center lg:table-cell">
						{m.enduser_attr_in_session()}
					</Table.Head>
					{#if mayDefine}
						<Table.Head class="w-20"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each attributes.data as attribute (attribute.id)}
					<Table.Row>
						<Table.Cell class="font-mono text-[13px] font-medium">{attribute.name}</Table.Cell>
						<Table.Cell class="text-gray-11">{ATTRIBUTE_TYPE[attribute.type]()}</Table.Cell>
						<Table.Cell
							class="hidden max-w-56 truncate text-gray-11 xl:table-cell"
							data-tooltip={rulesText(attribute.type, attribute.validation) || undefined}
						>
							{rulesText(attribute.type, attribute.validation)}
						</Table.Cell>
						<Table.Cell
							class="hidden max-w-40 truncate md:table-cell"
							data-tooltip={valueLabel(attribute.default) || undefined}
						>
							{valueLabel(attribute.default)}
						</Table.Cell>
						<Table.Cell class="hidden text-gray-11 sm:table-cell">
							{SCOPE[attribute.scope]()}
						</Table.Cell>
						<Table.Cell class="hidden text-gray-11 lg:table-cell">
							{WRITABLE[attribute.writable_by]()}
						</Table.Cell>
						{#if withWriters}
							{@const writers = writersText(attribute, names)}
							<Table.Cell
								class="hidden max-w-56 truncate text-gray-11 lg:table-cell"
								data-testid="attribute-writers"
								data-tooltip={writers && writers.all !== writers.shown ? writers.all : undefined}
							>
								{writers?.shown ?? ''}
							</Table.Cell>
						{/if}
						<Table.Cell class="hidden text-center lg:table-cell">
							{#if attribute.include_in_session}
								<CheckIcon class="mx-auto size-4" aria-hidden="true" />
								<span class="sr-only">{m.enduser_attr_in_session()}</span>
							{/if}
						</Table.Cell>
						{#if mayDefine}
							<Table.Cell class="text-right whitespace-nowrap">
								{#if mayChange(attribute)}
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.enduser_attr_edit_named({ name: attribute.name })}
										onclick={() => {
											editing = attribute;
											dialogOpen = true;
										}}
									>
										<PencilIcon aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.enduser_attr_delete_named({ name: attribute.name })}
										onclick={() => {
											removing = attribute;
											removeOpen = true;
										}}
									>
										<Trash2Icon aria-hidden="true" />
									</Button>
								{/if}
							</Table.Cell>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</Card>

{#if mayDefine}
	<AttributeDialog
		bind:open={dialogOpen}
		{projectId}
		{editing}
		keepsWriters={keepsWriters(attributes.data)}
	/>
{/if}
{#if removing}
	{@const attribute = removing}
	<TypeToConfirm
		bind:open={removeOpen}
		title={m.enduser_attr_delete_title({ name: attribute.name })}
		description={m.enduser_attr_delete_body()}
		name={attribute.name}
		confirmLabel={m.action_delete()}
		onConfirm={(typed) => remove(attribute, typed)}
	/>
{/if}
