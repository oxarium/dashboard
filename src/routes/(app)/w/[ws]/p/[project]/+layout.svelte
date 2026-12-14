<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const shell = useShell();
</script>

{#if shell.projectGone}
	<!-- Deleted while one of its screens was open: every screen of it says so, once. -->
	<div data-testid="project-gone">
		<EmptyState title={m.project_gone()}>
			{#snippet action()}
				{#if shell.workspace}
					<Button href={to.projects(shell.workspace.slug)} variant="outline">
						{m.nav_projects()}
					</Button>
				{/if}
			{/snippet}
		</EmptyState>
	</div>
{:else if shell.project}
	{@render children()}
{/if}
