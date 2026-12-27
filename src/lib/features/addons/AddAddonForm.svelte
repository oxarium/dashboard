<script lang="ts">
	import { toApiError } from '#lib/api/errors.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import AppAnswers from '#lib/features/apps/AppAnswers.svelte';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import MemoryNeed from '#lib/features/apps/MemoryNeed.svelte';
	import { appQuery } from '#lib/features/apps/api.js';
	import { answers, questionsIn, unanswered } from '#lib/features/apps/model.js';
	import { findingText } from '#lib/features/apps/words.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { untrack } from 'svelte';
	import KeyFields from './KeyFields.svelte';
	import KeyNames from './KeyNames.svelte';
	import PreviewsChoice from './PreviewsChoice.svelte';
	import {
		addAddon,
		checkAddonQuery,
		refreshAddons,
		type Addon,
		type AddonCheck,
		type AddonRequest
	} from './api';
	import { ADDON_NAME_MAX, emptyKeys } from './model';

	/**
	 * Adding one thing of the catalogue to an environment. Everything is filled in already: a name
	 * that is free, and what the project's variables are called.
	 */
	let {
		environmentId,
		slug,
		onadded
	}: { environmentId: string; slug: string; onadded: (addon: Addon) => unknown } = $props();

	const app = createQuery(() => appQuery(slug));

	/** What somebody typed; until then it is what the server proposes. */
	let typed = $state<string | null>(null);
	let keys = $state<Record<string, string>>({});
	let values = $state<Record<string, string>>({});
	let previews = $state<Addon['previews']>('own');
	/** The names suit almost everybody, so they are fields only for whoever wants others. */
	let wanted = $state(false);

	const request = $derived.by((): AddonRequest => {
		const name = typed?.trim();
		const wished = Object.entries(keys)
			.map(([own, key]) => [own, key.trim()] as const)
			.filter(([, key]) => key !== '');
		return {
			slug,
			...(name ? { name } : {}),
			...(wished.length > 0 ? { variables: Object.fromEntries(wished) } : {})
		};
	});
	// Looked at once the typing rests.
	let rested = $state.raw(untrack(() => request));
	$effect(() => {
		const next = request;
		const timer = setTimeout(() => (rested = next), 400);
		return () => clearTimeout(timer);
	});
	const check = createQuery(() => checkAddonQuery(environmentId, rested));
	// A name that cannot be had is said on its field; what the last good answer proposed stays.
	let last = $state.raw<AddonCheck>();
	$effect.pre(() => {
		if (check.data) last = check.data;
	});
	const answer = $derived(check.data ?? last);
	const seen = $derived(check.isError ? toApiError(check.error).fields : {});
	const name = $derived(typed ?? answer?.name ?? '');
	/** What stands in its way, whatever is typed here: no room, or a name of its file is taken. */
	const blocked = $derived((answer?.errors ?? []).filter((one) => one.code !== 'needs_answer'));

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	// One that is refused has to be in sight as well: what is wrong with it is said on its field.
	const renaming = $derived(
		wanted ||
			Object.keys(keys).length > 0 ||
			Object.keys({ ...seen, ...form.fields }).some((one) => one.startsWith('variables.'))
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (blocked.length > 0) return;
		const questions = app.data?.questions ?? [];
		const missing: Record<string, string> = {
			...Object.fromEntries(
				unanswered(questions, values).map((one) => [`values.${one.name}`, m.field_required()])
			),
			...emptyKeys(keys)
		};
		if (!name.trim()) missing.name = m.field_required();
		if (!form.setFields(missing)) return;
		await form.run(
			async () => {
				const added = await addAddon(environmentId, {
					...request,
					values: answers([...questions, ...(answer?.variables ?? [])], values),
					previews
				});
				await refreshAddons(environmentId);
				onadded(added);
			},
			{
				onError: (error) => {
					if (error.code !== 'name_taken') return false;
					form.fields = { name: error.message };
					return true;
				}
			}
		);
	}
</script>

<Dialog.Header class="flex-row items-center gap-3">
	{#if app.data}
		<AppLogo name={app.data.name} src={app.data.logo_url} class="size-9 p-1.5" />
	{:else}
		<Skeleton class="size-9 rounded-md" />
	{/if}
	<Dialog.Title>{m.addon_add_title({ name: app.data?.name ?? '' })}</Dialog.Title>
</Dialog.Header>
{#if app.isError}
	<QueryError error={app.error} retry={() => app.refetch()} />
{:else if check.isError && !answer && Object.keys(seen).length === 0}
	<QueryError error={check.error} retry={() => check.refetch()} />
{:else if !app.data || !answer}
	<div class="grid gap-3" aria-busy="true">
		<Skeleton class="h-4 w-20" /><Skeleton class="h-9 w-full" />
		<Skeleton class="mt-2 h-4 w-24" /><Skeleton class="h-9 w-full" />
	</div>
{:else}
	<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
		{#if blocked.length > 0}
			<FormError message={[...new Set(blocked.map(findingText))].join(' ')} />
		{/if}
		<AppAnswers
			bind:name={() => name, (value) => (typed = value)}
			bind:values
			questions={questionsIn(app.data.questions, app.data.translations, getLocale())}
			check={answer}
			{form}
			nameError={seen.name}
			nameMax={ADDON_NAME_MAX}
		>
			{#if renaming}
				<KeyFields gives={answer.gives} bind:keys {form} {seen} focus={wanted} />
			{:else}
				<KeyNames gives={[...answer.gives, ...answer.names]} onrename={() => (wanted = true)} />
			{/if}
			{#snippet extra()}<PreviewsChoice bind:value={previews} />{/snippet}
		</AppAnswers>
		<Dialog.Footer class="sm:items-center">
			{#if answer.memory_mb !== null}
				<p class="text-[13px] sm:mr-auto">
					<span class="text-gray-11">{m.compute_memory()}</span>
					<MemoryNeed check={answer} />
				</p>
			{/if}
			{#if blocked.length === 0}
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.action_add()}
				</Button>
			{/if}
		</Dialog.Footer>
	</form>
{/if}
