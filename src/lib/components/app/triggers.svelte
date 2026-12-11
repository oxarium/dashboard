<script lang="ts" module>
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';

	/** Shared by the lightweight placeholders (LazyMenu) and the real menu triggers. */
	export const SWITCHER_TRIGGER =
		'flex h-7 max-w-48 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-3';

	export const ACCOUNT_TRIGGER =
		'flex size-8 items-center justify-center rounded-full border border-line-strong bg-gray-3 text-xs font-semibold outline-none hover:bg-gray-4 focus-visible:ring-2 focus-visible:ring-ring';

	export function environmentTrigger(production: boolean, empty: boolean): string {
		return cn(
			'flex h-7 max-w-48 items-center gap-1.5 rounded-md border px-2 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
			production
				? 'border-warning-line bg-warning-subtle text-warning-text hover:brightness-95'
				: 'border-transparent hover:bg-gray-3 aria-expanded:bg-gray-3',
			empty && 'text-gray-11'
		);
	}

	export function initials(name: string): string {
		return (
			name
				.split(/\s+/)
				.filter(Boolean)
				.slice(0, 2)
				.map((part) => part[0]?.toUpperCase() ?? '')
				.join('') || '?'
		);
	}

	export { switcherContent, environmentContent };
</script>

{#snippet switcherContent(text: string, muted: boolean)}
	<span class="truncate {muted ? 'text-gray-11' : ''}">{text}</span>
	<ChevronsUpDownIcon class="size-3.5 shrink-0 text-gray-11" aria-hidden="true" />
{/snippet}

{#snippet environmentContent(name: string, production: boolean)}
	<span class="truncate font-mono text-[12.5px]">{name}</span>
	{#if production}
		<span class="sr-only">({m.env_kind_production()})</span>
	{/if}
	<ChevronsUpDownIcon class="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
{/snippet}
