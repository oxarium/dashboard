<script lang="ts">
	import { page } from '$app/state';
	import { ApiError, describeError } from '#lib/api/errors.js';
	import { failureOf, parentPath } from '#lib/api/failure.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	/**
	 * A read that failed: one line, and the one way forward that fits it (`failureOf`). Try again
	 * for what may pass; nothing to press while the server named a wait, the page asks again when
	 * it is over; the list it came from for something deleted; the members for a role too low.
	 * Red is for what is broken. No connection, a busy server or a missing role are not.
	 */
	let {
		error,
		retry,
		back
	}: {
		error: unknown;
		retry?: (() => unknown) | undefined;
		/** Where the thing was listed, when that is not one step up in the address. */
		back?: string | undefined;
	} = $props();

	const failure = $derived(failureOf(error));
	const up = $derived(back ?? parentPath(page.url.pathname));
	const members = $derived(
		page.params.ws && page.route.id !== '/(app)/w/[ws]/members'
			? to.members(page.params.ws)
			: undefined
	);
	// Asking sooner than a rate limit allows only makes the wait longer.
	const limited = $derived(error instanceof ApiError && error.status === 429);
	const pressable = $derived(
		retry && (failure.way === 'retry' || (failure.way === 'wait' && !limited))
	);

	// A named wait ends by itself: ask again when it is over (a failure brings a new error and
	// with it the next wait). A tab nobody looks at does not ask; coming back to it does.
	$effect(() => {
		if (failure.way !== 'wait' || failure.waitS === undefined || !retry) return;
		const again = retry;
		const timer = setTimeout(() => {
			if (!document.hidden) again();
		}, failure.waitS * 1000);
		return () => clearTimeout(timer);
	});
</script>

<div
	role="alert"
	data-way={failure.way}
	class={[
		'notice flex flex-wrap items-center gap-x-3 gap-y-2 text-sm',
		!failure.calm && 'notice-danger text-danger-text'
	]}
>
	<span class="min-w-0 flex-1">{describeError(error)}</span>
	{#if pressable}
		<Button size="sm" variant="outline" onclick={() => retry?.()}>{m.action_retry()}</Button>
	{:else if failure.way === 'back' && up}
		<Button size="sm" variant="outline" href={up}>{m.failure_back()}</Button>
	{:else if failure.way === 'ask' && members}
		<Button size="sm" variant="outline" href={members}>{m.nav_members()}</Button>
	{/if}
</div>
