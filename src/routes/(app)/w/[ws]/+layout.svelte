<script lang="ts">
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import type { LayoutProps } from './$types';

	let { children, params }: LayoutProps = $props();
	const shell = useShell();

	$effect(() => {
		try {
			// Only the slug, so "/" reopens the last workspace. Not sensitive.
			localStorage.setItem('last-workspace', params.ws);
		} catch {
			// Storage unavailable: not important.
		}
	});
</script>

<!-- Pages below may assume the workspace exists; it can disappear (deleted, membership removed). -->
{#if shell.workspace}
	{@render children()}
{/if}
