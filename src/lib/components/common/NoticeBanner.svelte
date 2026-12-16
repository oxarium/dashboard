<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { NavIconName } from '#lib/features/shell/nav-icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';

	/**
	 * News worth one look (a new part of the product): a tinted band with its mark, a title in
	 * plain words and the way there. Once dismissed it stays away in this browser (`id` names it).
	 */
	let {
		id,
		icon,
		title,
		body,
		action
	}: {
		id: string;
		icon: NavIconName;
		title: string;
		body?: string;
		action: { href: string; label: string };
	} = $props();

	const KEY = $derived(`notice:${id}`);
	const read = (key: string) => {
		try {
			return localStorage.getItem(key) === 'dismissed';
		} catch {
			return false;
		}
	};
	// Read again when the notice changes; dismissing overrides it until then.
	let dismissed = $derived(read(KEY));

	function dismiss() {
		dismissed = true;
		try {
			localStorage.setItem(KEY, 'dismissed');
		} catch {
			// Private mode: it stays away until the page is opened again.
		}
	}
	const headingId = $props.id();
</script>

{#if !dismissed}
	<section
		aria-labelledby={headingId}
		data-testid="notice-{id}"
		class="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-xl border border-accent-line bg-accent-subtle px-5 py-5 sm:flex-nowrap sm:px-6"
	>
		<span
			class="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent-9 text-primary-foreground"
			aria-hidden="true"
		>
			<NavIcon name={icon} class="size-5" />
		</span>
		<div class="min-w-0 flex-1 basis-60">
			<h2 id={headingId} class="font-display text-xl leading-7 font-normal tracking-[-0.01em]">
				{title}
			</h2>
			{#if body}<p class="mt-0.5 text-sm text-gray-11">{body}</p>{/if}
		</div>
		<div class="flex shrink-0 items-center gap-2">
			<!-- Outlined: the page's one filled action stays the page's own. -->
			<Button href={action.href} variant="outline">
				{action.label}
				<ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
			</Button>
			<button
				type="button"
				class="-mr-2 flex size-8 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				aria-label={m.notice_dismiss()}
				data-tooltip={m.notice_dismiss()}
				onclick={dismiss}
			>
				<NavIcon name="x" class="size-4" />
			</button>
		</div>
	</section>
{/if}
