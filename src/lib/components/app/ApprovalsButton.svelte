<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	let { pending }: { pending: number } = $props();
	const shell = useShell();
	const label = $derived(
		pending > 0 ? m.approvals_badge_label({ count: pending }) : m.nav_approvals()
	);
</script>

<a
	href={to.approvals(shell.workspace!.slug)}
	aria-label={label}
	data-tooltip={label}
	class="relative flex size-8 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<NavIcon name="shield-check" class="size-[18px]" />
	{#if pending > 0}
		<span
			class="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning-text px-1 text-[10px] font-semibold text-white tabular-nums dark:text-gray-1"
			aria-hidden="true"
		>
			{pending > 99 ? '99+' : pending}
		</span>
	{/if}
</a>
