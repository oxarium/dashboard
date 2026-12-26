<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import type { ResolvedPathname } from '$app/types';
	import AppLogo from './AppLogo.svelte';
	import type { AppSummary } from './api';
	import { textsIn } from './model';

	/**
	 * Apps of the catalogue in cells between hairlines, however many fit a row: each draws its
	 * right and lower line, and the sheet cuts the outermost ones. A cell leads somewhere (`href`)
	 * or is pressed (`onpick`).
	 */
	let {
		apps,
		href,
		onpick,
		onintent
	}: {
		/** undefined: on their way. */
		apps: readonly AppSummary[] | undefined;
		href?: (app: AppSummary) => ResolvedPathname;
		onpick?: (app: AppSummary) => void;
		/** The pointer or the keyboard is on it: what it opens can be asked for already. */
		onintent?: (app: AppSummary) => void;
	} = $props();

	const CELLS = '-mr-px -mb-px grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))]';
	const CELL = 'relative flex items-start gap-3.5 border-r border-b border-line px-5 py-4.5';
	const NAME =
		'block max-w-full truncate text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';
</script>

{#if apps}
	<ul class={CELLS} data-testid="apps">
		{#each apps as app (app.slug)}
			<li class="{CELL} hover:bg-gray-2">
				<AppLogo name={app.name} src={app.logo_url} />
				<div class="min-w-0 flex-1">
					{#if href}
						<a
							href={href(app)}
							class={NAME}
							onpointerenter={() => onintent?.(app)}
							onfocus={() => onintent?.(app)}
						>
							{app.name}
						</a>
					{:else}
						<button
							type="button"
							class={NAME}
							onpointerenter={() => onintent?.(app)}
							onfocus={() => onintent?.(app)}
							onclick={() => onpick?.(app)}
						>
							{app.name}
						</button>
					{/if}
					<p class="mt-0.5 line-clamp-2 text-[13px] leading-[1.125rem] text-gray-11">
						{textsIn(app.translations, getLocale()).description ?? app.description}
					</p>
				</div>
			</li>
		{/each}
	</ul>
{:else}
	<div class={CELLS} aria-busy="true">
		{#each { length: 9 }, i (i)}
			<div class={CELL}>
				<Skeleton class="size-10 rounded-lg" />
				<div class="grid flex-1 gap-2 pt-1">
					<Skeleton class="h-3.5 w-28" /><Skeleton class="h-3 w-44" />
				</div>
			</div>
		{/each}
	</div>
{/if}
