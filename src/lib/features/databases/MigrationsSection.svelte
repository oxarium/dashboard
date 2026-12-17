<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { notOnServer } from '#lib/api/errors.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { migrationsQuery } from './api';

	/**
	 * The migration files this database has had applied, newest first. Read-only: the files
	 * live in the repository, and deployments or the CLI plan and apply them.
	 */
	let { databaseId }: { databaseId: string } = $props();

	const migrations = createQuery(() => migrationsQuery(databaseId));
	const newestFirst = $derived((migrations.data ?? []).toReversed());
	// A long history stays short until asked for.
	const FIRST = 10;
	let all = $state(false);
	const shown = $derived(all ? newestFirst : newestFirst.slice(0, FIRST));
</script>

<!-- A server from before migrations has nothing to show here. -->
{#if !notOnServer(migrations.error)}
	<Card
		title={m.db_migrations()}
		count={newestFirst.length > 0 ? String(newestFirst.length) : undefined}
		flush
	>
		{#snippet actions()}
			{#if !all && newestFirst.length > FIRST}
				<Button variant="ghost" size="sm" onclick={() => (all = true)}>
					{m.db_migrations_show_all({ count: newestFirst.length })}
				</Button>
			{/if}
		{/snippet}
		{#if migrations.isPending}
			<div class="px-5"><RowsSkeleton rows={2} columns={3} /></div>
		{:else if migrations.isError}
			<div class="p-5">
				<QueryError error={migrations.error} retry={() => migrations.refetch()} />
			</div>
		{:else if newestFirst.length === 0}
			<p class="px-5 py-4 text-sm text-gray-11">{m.db_migrations_empty()}</p>
		{:else}
			<ul class="rows" aria-label={m.db_migrations()} data-testid="db-migrations">
				{#each shown as migration (migration.name)}
					<li class="row flex-wrap gap-y-1 py-2 text-sm">
						<code class="min-w-0 truncate font-mono text-[13px]">{migration.name}</code>
						<code class="font-mono text-xs text-gray-11" title={migration.sha256}>
							{migration.sha256.slice(0, 12)}
						</code>
						<span class="ml-auto text-gray-11">
							{m.db_migrations_applied()}
							<RelativeTime iso={migration.applied_at} class="mr-2" />
							{migration.deployment_id
								? m.db_migrations_by_deployment()
								: m.db_migrations_by_hand()}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
{/if}
