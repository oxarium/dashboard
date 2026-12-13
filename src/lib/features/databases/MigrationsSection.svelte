<script lang="ts">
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
	<section aria-labelledby="db-migrations" class="grid gap-3">
		<div class="flex flex-wrap items-baseline gap-3">
			<h2 id="db-migrations" class="text-sm font-semibold">{m.db_migrations()}</h2>
			{#if newestFirst.length > 0}
				<span class="text-sm text-gray-11">
					{m.db_migrations_count({ count: newestFirst.length })}
				</span>
			{/if}
		</div>
		{#if migrations.isPending}
			<RowsSkeleton rows={2} columns={3} />
		{:else if migrations.isError}
			<QueryError error={migrations.error} retry={() => migrations.refetch()} />
		{:else if newestFirst.length === 0}
			<p class="hollow px-4 py-4 text-sm text-gray-11">{m.db_migrations_empty()}</p>
		{:else}
			<ul
				class="divide-y overflow-hidden card"
				aria-labelledby="db-migrations"
				data-testid="db-migrations"
			>
				{#each shown as migration (migration.name)}
					<li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
						<code class="min-w-0 truncate font-mono text-[13px]">{migration.name}</code>
						<code class="font-mono text-xs text-gray-11" title={migration.sha256}>
							{migration.sha256.slice(0, 12)}
						</code>
						<span class="ml-auto text-gray-11">
							{m.db_migrations_applied()}
							<RelativeTime iso={migration.applied_at} />
							· {migration.deployment_id
								? m.db_migrations_by_deployment()
								: m.db_migrations_by_hand()}
						</span>
					</li>
				{/each}
			</ul>
			{#if !all && newestFirst.length > FIRST}
				<Button variant="outline" size="sm" class="w-fit" onclick={() => (all = true)}>
					{m.db_migrations_show_all({ count: newestFirst.length })}
				</Button>
			{/if}
		{/if}
	</section>
{/if}
