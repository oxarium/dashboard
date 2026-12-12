<script lang="ts" module>
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	/** Shared by the lightweight placeholders (LazyMenu) and the real menu triggers. */
	export const SWITCHER_TRIGGER =
		'flex h-8 max-w-44 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium outline-none transition-colors hover:bg-gray-12/5 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-12/5 sm:max-w-52';

	export const ACCOUNT_TRIGGER =
		'flex size-8 items-center justify-center rounded-full border border-line-strong bg-card text-xs font-semibold shadow-[var(--elev-xs),var(--edge)] outline-none transition-[border-color,box-shadow] hover:border-gray-8 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:border-gray-8';

	/** The environment chip. Production is tinted: every change made under it is live. */
	export function environmentTrigger(production: boolean): string {
		return cn(
			'flex h-7 max-w-40 items-center gap-1.5 rounded-full border pr-1.5 pl-2.5 text-[13px] font-medium shadow-xs outline-none transition-[border-color,background-color] focus-visible:ring-2 focus-visible:ring-ring',
			production
				? 'border-warning-line bg-warning-subtle text-warning-text hover:border-warning-solid/60 aria-expanded:border-warning-solid/60'
				: 'border-line-strong bg-card hover:border-gray-8 aria-expanded:border-gray-8'
		);
	}

	/** "Workspace: Acme": the spoken name has to contain the text on the control. */
	export function named(label: string, name: string | undefined): string {
		return name ? `${label}: ${name}` : label;
	}

	/** "Environment: production (Production)": the kind is said, the amber tint only shows it. */
	export function environmentLabel(name: string | undefined, production: boolean): string {
		const label = named(m.switcher_environment(), name);
		const kind = m.env_kind_production();
		// An environment named "production" already says it.
		return production && name && name.toLowerCase() !== kind.toLowerCase()
			? `${label} (${kind})`
			: label;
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

	export { switcherContent, environmentContent, environmentDot, initialsMark };
</script>

<!-- Drawn by CSS: the initials are a picture of the person, their name is the label. -->
{#snippet initialsMark(name: string)}
	<span
		class="before:content-[attr(data-initials)]"
		data-initials={initials(name)}
		aria-hidden="true"
	></span>
{/snippet}

{#snippet switcherContent(text: string, muted: boolean)}
	<span class="truncate {muted ? 'text-gray-11' : ''}">{text}</span>
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0 text-gray-10" />
{/snippet}

{#snippet environmentDot(production: boolean)}
	<span
		class={cn(
			'size-1.5 shrink-0 rounded-full',
			production ? 'bg-warning-solid text-warning-solid motion-safe:animate-beat' : 'bg-gray-9'
		)}
		aria-hidden="true"
	></span>
{/snippet}

{#snippet environmentContent(name: string, production: boolean)}
	{@render environmentDot(production)}
	<span class="truncate font-mono text-[12.5px]">{name}</span>
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0 opacity-60" />
{/snippet}
