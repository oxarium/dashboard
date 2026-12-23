<script lang="ts">
	import { notOnServer } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { countLabel, dayTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { peopleQuery, type Person } from './people';

	/** The people of the workspace, each with the projects they have an account in. */
	let { workspaceId, ws }: { workspaceId: string; ws: string } = $props();

	let term = $state('');
	let search = $state('');
	// Search after a pause in typing, not on every key.
	$effect(() => {
		const value = term.trim();
		const timer = setTimeout(() => (search = value), 300);
		return () => clearTimeout(timer);
	});

	const people = createInfiniteQuery(() => ({
		...peopleQuery(workspaceId, search),
		placeholderData: keepPreviousData
	}));
	const list = $derived(people.data?.pages.flatMap((page) => page.data) ?? []);
	const total = $derived(people.data?.pages[0]?.total);

	// Two names, then how many more: the row stays one line.
	const SHOWN = 2;
	const projectNames = (person: Person) => {
		// The last used first; the server may send only some, `projects` counts them all.
		const names = person.used_projects.slice(0, SHOWN).map((project) => project.name);
		const more = person.projects - names.length;
		return more > 0 ? `${names.join(', ')} +${formatNumber(more)}` : names.join(', ');
	};
	const display = (person: Person) => person.name ?? person.email;
</script>

<Card
	title={m.enduser_tab_users()}
	count={total !== undefined && total > 0 ? countLabel(total) : undefined}
	flush
	class="min-w-0"
>
	{#if people.isPending}
		<div class="p-5"><RowsSkeleton rows={6} columns={4} /></div>
	{:else if people.isError && notOnServer(people.error)}
		<div class="p-5"><WaitingForBackend name={m.enduser_tab_users()} /></div>
	{:else if people.isError}
		<div class="p-5"><QueryError error={people.error} retry={() => people.refetch()} /></div>
	{:else if list.length === 0 && !search}
		<div class="px-5 py-2"><EmptyState icon="users-round" title={m.enduser_empty()} /></div>
	{:else}
		<div class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
			<div class="relative min-w-40 flex-1 sm:max-w-72">
				<SearchIcon
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-10"
					aria-hidden="true"
				/>
				<Input
					type="search"
					bind:value={term}
					aria-label={m.enduser_search()}
					placeholder={m.enduser_search()}
					maxlength={200}
					autocomplete="off"
					class="pl-8"
				/>
			</div>
		</div>
		{#if list.length === 0}
			<div class="px-5 py-2"><EmptyState title={m.enduser_empty_filtered()} /></div>
		{:else}
			<div class={cn('transition-opacity', people.isPlaceholderData && 'opacity-60')}>
				<Table.Root
					more={{
						has: people.hasNextPage,
						loading: people.isFetchingNextPage,
						load: () => people.fetchNextPage(),
						total
					}}
					class={IN_CARD}
				>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.enduser_col_user()}</Table.Head>
							<Table.Head class="hidden md:table-cell">{m.enduser_col_projects()}</Table.Head>
							<!-- The server sends the newest first: the column that order follows. -->
							<Table.Head class="hidden text-right sm:table-cell">{m.field_joined()}</Table.Head>
							<Table.Head class="hidden text-right sm:table-cell">
								{m.enduser_col_seen()}
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each list as person (person.id)}
							<Table.Row>
								<Table.Cell>
									<div class="flex min-w-0 items-center gap-3">
										<Monogram name={display(person)} seed={person.id} class="size-8 text-[13px]" />
										<div class="grid min-w-0 leading-tight">
											<a
												href={to.workspacePerson(ws, person.id)}
												class="truncate rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
											>
												{display(person)}
											</a>
											{#if person.name}
												<span class="truncate text-sm text-gray-11">{person.email}</span>
											{/if}
										</div>
									</div>
								</Table.Cell>
								<Table.Cell class="hidden text-gray-11 md:table-cell" data-testid="person-projects">
									{projectNames(person)}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 tabular-nums sm:table-cell">
									{dayTime(person.created_at)}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
									{#if person.last_seen_at}
										<RelativeTime iso={person.last_seen_at} />
									{:else}
										{m.enduser_never_seen()}
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	{/if}
</Card>
