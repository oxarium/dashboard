<script lang="ts" module>
	import { ApiError } from '#lib/api/errors.js';
	import type { Component } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component, whatever its props
	type AnyComponent = Component<any>;
	type Loader = () => Promise<{ default: AnyComponent }>;

	// By loader, so a view's code is asked for once however many places show it. A loader must be
	// one function that lives as long as the module (a `const`), not one made per render.
	const views = new SvelteMap<Loader, AnyComponent>();
	const failures = new SvelteMap<Loader, unknown>();
	/** Loaders whose code is loading or loaded (plain bookkeeping, nothing renders from it). */
	const requested = new WeakSet<Loader>();

	/** Starts loading a view's code, so that showing it later is instant. */
	export function preload(load: Loader): void {
		if (requested.has(load)) return;
		requested.add(load);
		failures.delete(load);
		load().then(
			(module) => views.set(load, module.default),
			() => {
				// Code that does not arrive is a connection that is not there: said as such, and
				// asked for again when the connection is back.
				requested.delete(load);
				failures.set(load, new ApiError({ status: 0, code: 'network' }));
				window.addEventListener('online', () => failures.has(load) && preload(load), {
					once: true
				});
			}
		);
	}

	/**
	 * For the tabs of a page whose sections load on demand: a handler for pointerover, focusin and
	 * touchstart on the document. A link to `<this page>/<key>` starts loading that section's code
	 * while the pointer or the focus is still on its way.
	 */
	export function tabIntent(loaders: Record<string, Loader>): (event: Event) => void {
		return (event) => {
			const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
			if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin) return;
			const at = link.pathname.lastIndexOf('/');
			const key = link.pathname.slice(at + 1);
			if (Object.hasOwn(loaders, key) && location.pathname.startsWith(link.pathname.slice(0, at)))
				preload(loaders[key]);
		};
	}
</script>

<script lang="ts" generics="C extends AnyComponent">
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import type { Snippet } from 'svelte';

	/**
	 * A view whose code loads when it is first shown: a section of a page that most visits never
	 * open. The snippet gets the component, so its props are checked as if it were imported.
	 */
	let { load, children }: { load: () => Promise<{ default: C }>; children: Snippet<[C]> } =
		$props();

	$effect(() => preload(load));
	const View = $derived(views.get(load) as C | undefined);
</script>

{#if View}
	{@render children(View)}
{:else if failures.has(load)}
	<QueryError error={failures.get(load)} retry={() => preload(load)} />
{:else}
	<div class="grid gap-3" aria-busy="true">
		<Skeleton class="h-9 w-72" />
		<Skeleton class="h-64" />
	</div>
{/if}
