<script lang="ts" module>
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	/** A crumb of the header: the name of the level, and the way to it. */
	export const CRUMB =
		'flex h-7 min-w-0 items-center rounded-md px-1.5 text-[13px] font-medium outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring';

	/**
	 * The switcher beside a crumb: the name is the link, this opens the list. Shared by the
	 * lightweight placeholders (LazyMenu) and the real menu triggers, like the two below.
	 */
	export const SWITCHER_TRIGGER =
		'flex h-7 max-w-44 min-w-7 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-3 aria-expanded:text-foreground';

	export const ENVIRONMENT_TRIGGER =
		'flex h-7 max-w-56 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-3';

	export const ACCOUNT_TRIGGER =
		'ml-1 flex size-7 items-center justify-center rounded-full bg-gray-4 text-[11px] font-semibold outline-none hover:bg-gray-5 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-5';

	/** "Workspace: Acme": the spoken name has to contain the text on the control. */
	export function named(label: string, name: string | undefined): string {
		return name ? `${label}: ${name}` : label;
	}

	/** "Environment: staging (preview)": the kind shown beside the name is part of the name. */
	export function environmentLabel(name: string | undefined, production: boolean): string {
		const label = named(m.switcher_environment(), name);
		const kind = production ? m.env_kind_production() : m.env_kind_preview();
		// An environment named "production" already says it.
		return name && name.toLowerCase() !== kind.toLowerCase() ? `${label} (${kind})` : label;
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

	export { switcherContent, environmentContent, environmentKind, initialsMark };
</script>

<!-- Drawn by CSS: the initials are a picture of the person, their name is the label. -->
{#snippet initialsMark(name: string)}
	<span
		class="before:content-[attr(data-initials)]"
		data-initials={initials(name)}
		aria-hidden="true"
	></span>
{/snippet}

<!-- With a name the crumb beside it says it; without one this says what can be picked. -->
{#snippet switcherContent(placeholder: string | undefined)}
	{#if placeholder}<span class="truncate pl-0.5">{placeholder}</span>{/if}
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0" />
{/snippet}

<!-- Production is tinted: every change made under it is live. -->
{#snippet environmentKind(production: boolean)}
	<span class={cn('tag', production && 'tag-warning')}>
		{production ? m.env_kind_production() : m.env_kind_preview()}
	</span>
{/snippet}

<!-- An environment named like its kind ("production") says it once, as the kind. -->
{#snippet environmentContent(name: string, production: boolean)}
	{@const kind = production ? m.env_kind_production() : m.env_kind_preview()}
	{#if name.toLowerCase() !== kind.toLowerCase()}
		<span class="truncate font-mono text-[12.5px]">{name}</span>
	{/if}
	{@render environmentKind(production)}
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0 text-gray-11" />
{/snippet}
