<script lang="ts" module>
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { m } from '#lib/paraglide/messages.js';

	const BASE =
		'flex h-7 items-center rounded-md text-sm outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-3';

	/** A name in the header: the level you are in, and the way to its first page. */
	export const CRUMB = `${BASE} min-w-0 px-1.5 font-semibold`;

	/**
	 * The switcher beside a name: the name is the link, this opens the list. Shared by the
	 * lightweight placeholders (LazyMenu) and the real menu triggers, like the two below.
	 */
	export const SWITCHER_TRIGGER = `${BASE} max-w-44 min-w-7 shrink-0 justify-center gap-1 px-1.5 text-gray-11 hover:text-foreground aria-expanded:text-foreground`;

	export const ENVIRONMENT_TRIGGER = `${BASE} max-w-56 min-w-0 gap-1.5 px-1.5`;

	export const ACCOUNT_TRIGGER =
		'ml-1 flex size-7 items-center justify-center rounded-full bg-gray-4 text-[11px] font-semibold outline-none hover:bg-gray-5 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-5';

	/** The person at the foot of the sidebar: initials, name and address, and the menu. */
	export const ACCOUNT_CARD =
		'flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-gray-3';

	/** The card's spoken name holds everything it shows (name and address). */
	export function accountCardLabel(label: string, name: string, email: string): string {
		return `${label}: ${name} ${email}`;
	}

	/** "Workspace: Acme": the spoken name has to contain the text on the control. */
	export function named(label: string, name: string | undefined): string {
		return name ? `${label}: ${name}` : label;
	}

	const kindLabel = (production: boolean) =>
		production ? m.env_kind_production() : m.env_kind_preview();

	/** "Environment: staging (preview)": the kind shown beside the name is part of the name. */
	export function environmentLabel(name: string | undefined, production: boolean): string {
		const label = named(m.switcher_environment(), name);
		const kind = kindLabel(production);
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

	export { switcherContent, environmentContent, environmentKind, initialsMark, accountCard };
</script>

<!-- Drawn by CSS: the initials are a picture of the person, their name is the label. -->
{#snippet initialsMark(name: string)}
	<span
		class="before:content-[attr(data-initials)]"
		data-initials={initials(name)}
		aria-hidden="true"
	></span>
{/snippet}

<!-- The account in the sidebar's foot: a round mark with the initials, then name and address. -->
{#snippet accountCard(name: string, email: string)}
	<span
		class="flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-sheet text-[11px] font-semibold before:content-[attr(data-initials)]"
		data-initials={initials(name)}
		aria-hidden="true"
	></span>
	<span class="grid min-w-0 flex-1 leading-tight">
		<span class="truncate text-sm font-medium">{name}</span>
		<span class="truncate text-xs text-gray-11">{email}</span>
	</span>
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0 text-gray-11" />
{/snippet}

<!-- With a name beside it this is only the control; without one it says what can be picked. -->
{#snippet switcherContent(placeholder: string | undefined)}
	{#if placeholder}<span class="truncate pl-0.5">{placeholder}</span>{/if}
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0" />
{/snippet}

<!-- The kind of an environment, in words. An environment named like its kind says it once. -->
{#snippet environmentKind(name: string, production: boolean)}
	{@const kind = kindLabel(production)}
	{#if name.toLowerCase() !== kind.toLowerCase()}
		<span class="shrink-0 text-[13px] text-gray-11">{kind}</span>
	{/if}
{/snippet}

<!-- An environment's name is typed (in a command, in an address): monospace. -->
{#snippet environmentContent(name: string, production: boolean)}
	<span class="truncate font-mono text-[13px]">{name}</span>
	{@render environmentKind(name, production)}
	<NavIcon name="chevrons-up-down" class="size-3.5 shrink-0 text-gray-11" />
{/snippet}
