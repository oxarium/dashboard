<script lang="ts" module>
	import type { DbTab } from '../../../params';
	import type { Component } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	// One route renders every section (`…/database/[[tab=dbtab]]`) and the sections after the
	// overview load on demand: each route node and each statically imported chunk costs the app
	// shell preload metadata, and the shell has a size budget (README, "Bundle size").
	const LOADERS: Record<DbTab, () => Promise<{ default: Component }>> = {
		tables: () => import('./TablesView.svelte'),
		sql: () => import('./SqlConsole.svelte'),
		backups: () => import('./BackupsView.svelte'),
		settings: () => import('./SettingsView.svelte')
	};
	const views = new SvelteMap<DbTab, Component>();
	const failures = new SvelteMap<DbTab, unknown>();
	/** Sections whose code is loading or loaded (plain bookkeeping, nothing renders from it). */
	const requested: Partial<Record<DbTab, true>> = {};

	const isLazy = (tab: string | undefined): tab is DbTab => tab !== undefined && tab in LOADERS;

	/** Starts loading a section's code (tab hover or focus), so opening it is instant. */
	export function preloadTab(tab: string | undefined): void {
		if (!isLazy(tab) || requested[tab]) return;
		requested[tab] = true;
		failures.delete(tab);
		LOADERS[tab]().then(
			(module) => views.set(tab, module.default),
			(error: unknown) => {
				delete requested[tab];
				failures.set(tab, error);
			}
		);
	}
</script>

<script lang="ts">
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import Overview from './Overview.svelte';

	let { tab }: { tab: string | undefined } = $props();

	$effect(() => preloadTab(tab));
</script>

{#if isLazy(tab)}
	{@const View = views.get(tab)}
	{#if View}
		<View />
	{:else if failures.has(tab)}
		<QueryError error={failures.get(tab)} retry={() => preloadTab(tab)} />
	{:else}
		<div class="grid gap-3" aria-busy="true">
			<Skeleton class="h-9 w-72" />
			<Skeleton class="h-64" />
		</div>
	{/if}
{:else}
	<Overview />
{/if}
