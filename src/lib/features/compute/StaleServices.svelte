<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { toast } from 'svelte-sonner';
	import { computeKeys, restart, type ServiceRuntime } from './api';

	/**
	 * Services that started before the last change of their environment's variables, and the
	 * restart that passes it on. Nothing while all of them run with it. The first line of a list
	 * of services, or (`apart`) on a sheet of its own above a page.
	 */
	let {
		environmentId,
		environmentName,
		services,
		text = m.compute_stale(),
		apart = false,
		disabled = false
	}: {
		environmentId: string;
		environmentName: string;
		services: ServiceRuntime[];
		text?: string;
		apart?: boolean;
		disabled?: boolean;
	} = $props();

	const shell = useShell();
	const stale = $derived(services.filter((one) => one.config_stale).map((one) => one.service_id));
	let restarting = $state(false);

	async function apply() {
		restarting = true;
		try {
			await restart(environmentId, stale);
			toast.success(m.compute_restarting({ env: environmentName }));
			await queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });
		} catch (error) {
			toastFailure(error);
		} finally {
			restarting = false;
		}
	}
</script>

{#if stale.length > 0}
	<div
		class={cn(
			'flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 text-sm',
			apart
				? 'mb-4 justify-between rounded-lg border border-line bg-sheet shadow-(--elev-sm)'
				: 'border-b border-line bg-warning-subtle'
		)}
		role="status"
		data-testid="stale-services"
	>
		<p class="flex min-w-0 items-center gap-2">
			<span class="dot shrink-0 text-amber" aria-hidden="true"></span>{text}
		</p>
		{#if shell.can('developer')}
			<Button size="sm" variant="outline" disabled={disabled || restarting} onclick={apply}>
				{m.compute_restart_all()}
			</Button>
		{/if}
	</div>
{/if}
