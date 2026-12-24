<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { scrollFocus } from '#lib/components/common/scroll-focus.js';
	import { m } from '#lib/paraglide/messages.js';
	import { firstDeployLines } from './first-deploy.js';

	/**
	 * Nothing deployed yet: the three lines from a computer without `oxa` to a deployment, each to
	 * copy. `tokens` is the way to a token that may deploy, for somebody who may make one.
	 */
	let {
		projectRef,
		environment,
		tokens = null
	}: { projectRef: string; environment: string; tokens?: ResolvedPathname | null } = $props();

	const lines = $derived(firstDeployLines(projectRef, environment));
	const steps = $derived([
		{
			id: 'install',
			label: m.first_deploy_install(),
			line: lines.install,
			copy: m.first_deploy_install_copy()
		},
		{
			id: 'login',
			label: m.first_deploy_login(),
			line: lines.login,
			copy: m.first_deploy_login_copy()
		},
		{
			id: 'deploy',
			label: m.first_deploy_folder(),
			line: lines.deploy,
			copy: m.compute_deploy_copy()
		}
	]);
</script>

<ol class="grid" data-testid="first-deploy">
	{#each steps as step, i (step.id)}
		<li
			class="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-line py-2 pr-3 pl-5 sm:pl-6 md:grid-cols-[1.5rem_13rem_minmax(0,1fr)_auto]"
			data-testid="first-deploy-{step.id}"
		>
			<span class="text-sm text-gray-10 tabular-nums" aria-hidden="true">{i + 1}</span>
			<span class="flex min-w-0 items-center gap-2 text-sm font-medium max-md:col-span-2">
				{step.label}
				{#if step.id === 'login' && tokens}
					<Button variant="link" size="sm" href={tokens}>
						{m.first_deploy_tokens()}
					</Button>
				{/if}
			</span>
			<code
				class="min-w-0 [scrollbar-width:thin] overflow-x-auto py-1.5 font-mono text-[13px] whitespace-nowrap text-gray-11 max-md:col-start-2"
				use:scrollFocus={m.code_scroll_region()}
			>
				{step.line}
			</code>
			<CopyButton value={step.line} variant="ghost" size="icon-sm" label={step.copy} />
		</li>
	{/each}
</ol>
