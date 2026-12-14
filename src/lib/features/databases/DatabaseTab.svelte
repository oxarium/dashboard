<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';
	import type { DbTab } from '../../../params';
	import type { Component } from 'svelte';

	// One route renders every section (`…/database/[[tab=dbtab]]`) and the sections after the
	// overview load on demand: each route node and each statically imported chunk costs the app
	// shell preload metadata, and the shell has a size budget (README, "Bundle size").
	const LOADERS: Record<DbTab, () => Promise<{ default: Component }>> = {
		tables: () => import('./TablesView.svelte'),
		sql: () => import('./SqlConsole.svelte'),
		backups: () => import('./BackupsView.svelte'),
		settings: () => import('./SettingsView.svelte')
	};
	const isLazy = (tab: string | undefined): tab is DbTab => tab !== undefined && tab in LOADERS;
	const onintent = tabIntent(LOADERS);
</script>

<script lang="ts">
	import Lazy from '#lib/components/common/Lazy.svelte';
	import Overview from './Overview.svelte';

	let { tab }: { tab: string | undefined } = $props();
</script>

<!-- A section's code starts loading when the pointer or the focus reaches its tab. -->
<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

{#if isLazy(tab)}
	<Lazy load={LOADERS[tab]}>
		{#snippet children(View)}<View />{/snippet}
	</Lazy>
{:else}
	<Overview />
{/if}
