<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { STORAGE_COMMAND } from '#lib/features/instance/settings.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { computeKeys } from './api';
	import { createDeployment, definitionsQuery, type CreatedDeployment } from './definitions-api';
	import { gitSource, imagesSource, type SourceError } from './deploy-source';
	import { repositoryQuery } from './deploys-api';

	/**
	 * Start a deployment by hand: a branch or commit of the linked repository (built here), or
	 * images that were built elsewhere. Sending a source archive is what `oxa deploy` does.
	 */
	let {
		open = $bindable(false),
		environmentId,
		environmentName,
		projectId,
		production,
		ondeployed
	}: {
		open?: boolean;
		environmentId: string;
		environmentName: string;
		projectId: string;
		production: boolean;
		ondeployed?: (deployment: CreatedDeployment) => void;
	} = $props();

	const shell = useShell();
	// Either builds a repository; the second needs no bucket (compute.md, "Any other Git").
	const builds = $derived(shell.has('builds') || shell.has('git'));
	const repository = createQuery(() => ({
		...repositoryQuery(projectId),
		enabled: open && builds && (shell.has('github') || shell.has('git'))
	}));
	const definitions = createQuery(() => ({ ...definitionsQuery(projectId), enabled: open }));
	/** A branch can be built only with a builder and a linked repository. */
	const linked = $derived(builds ? (repository.data ?? null) : null);
	const services = $derived(definitions.data ?? []);
	const loading = $derived(definitions.isPending || (builds && repository.isLoading));

	let kind = $state<'git' | 'images'>('git');
	let ref = $state('');
	let images = $state<Record<string, string>>({});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const source = $derived(linked ? kind : 'images');

	// A fresh form each time it opens, started once on the branch production deploys from.
	let wasOpen = false;
	let prefilled = false;
	$effect(() => {
		if (open && !wasOpen) {
			ref = '';
			images = {};
			kind = 'git';
			prefilled = false;
		}
		wasOpen = open;
	});
	$effect(() => {
		if (!open || !linked || prefilled) return;
		prefilled = true;
		ref = linked.production_branch ?? '';
	});

	const COPY: Record<SourceError, () => string> = {
		required: m.field_required,
		ref_invalid: m.compute_new_ref_invalid,
		image_invalid: m.compute_new_image_invalid
	};

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const names = services.map((d) => d.name);
		const parsed =
			source === 'git'
				? gitSource(ref)
				: imagesSource(Object.fromEntries(names.map((name) => [name, images[name] ?? ''])));
		if (typeof parsed === 'string') {
			form.setFields({ 'source.branch': COPY[parsed]() });
			return;
		}
		if ('fields' in parsed) {
			const empty = Object.values(parsed.fields).every((code) => code === 'required');
			// Nothing filled in: one message on the first field instead of one per service.
			const shown = empty
				? Object.entries(parsed.fields).slice(0, 1)
				: Object.entries(parsed.fields);
			form.setFields(
				Object.fromEntries(
					shown.map(([name, code]) => [
						`source.images.${name}`,
						empty ? m.compute_new_image_required() : COPY[code]()
					])
				)
			);
			return;
		}
		await form.run(async () => {
			const deployment = await createDeployment(environmentId, parsed);
			await queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });
			toast.success(m.compute_new_started({ number: deployment.number }));
			open = false;
			ondeployed?.(deployment);
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.compute_new_title({ env: environmentName })}</Dialog.Title>
				{#if production}
					<Dialog.Description>{m.compute_new_production()}</Dialog.Description>
				{/if}
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if loading}
				<div class="grid gap-3" aria-busy="true">
					<Skeleton class="h-8 w-48" />
					<Skeleton class="h-9" />
				</div>
			{:else if definitions.isError}
				<QueryError error={definitions.error} retry={() => definitions.refetch()} />
			{:else}
				{#if linked}
					<Choice
						bind:value={kind}
						name="deploy-source"
						legend={m.compute_new_source()}
						options={[
							{ value: 'git', label: m.compute_new_source_git() },
							{ value: 'images', label: m.compute_new_source_images() }
						]}
					/>
				{:else}
					{#if !builds && !shell.cloud}
						<!-- A self-hosted server builds with its bucket: without one, images built elsewhere. -->
						<div class="grid gap-1.5 text-sm text-gray-11">
							<p>{m.storage_off_builds()}</p>
							<p class="flex min-w-0 items-center gap-1">
								<code class="min-w-0 truncate font-mono text-[13px]">{STORAGE_COMMAND}</code>
								<CopyButton
									value={STORAGE_COMMAND}
									label={m.storage_off_copy()}
									variant="ghost"
									size="icon-sm"
								/>
							</p>
						</div>
					{:else}
						<p class="text-sm text-gray-11">
							{builds ? m.compute_new_no_repository() : m.compute_new_no_builds()}
							{#if builds && shell.workspace}
								<a
									class="font-medium text-foreground underline underline-offset-2"
									href={to.projectSettings(shell.workspace.slug, projectId)}
								>
									{m.compute_new_settings_link()}
								</a>
							{/if}
						</p>
					{/if}
				{/if}

				{#if source === 'git' && linked}
					<Field
						id="deploy-ref"
						label={m.compute_new_ref()}
						hint={m.compute_new_ref_hint({ repository: linked.repository })}
						error={form.fields['source.branch'] ?? form.fields['source.sha']}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={ref}
								placeholder={linked.production_branch ?? m.git_branch_default()}
								maxlength={255}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => {
									form.clear('source.branch');
									form.clear('source.sha');
								}}
							/>
						{/snippet}
					</Field>
				{:else if services.length === 0}
					<p class="text-sm text-gray-11">
						{m.compute_new_no_services()}
						{#if shell.workspace}
							<a
								class="font-medium text-foreground underline underline-offset-2"
								href={to.projectSettings(shell.workspace.slug, projectId)}
							>
								{m.compute_new_settings_link()}
							</a>
						{/if}
					</p>
				{:else}
					<fieldset class="grid gap-3">
						<legend class="mb-1.5 text-sm text-gray-11">{m.compute_new_images_hint()}</legend>
						{#each services as definition (definition.id)}
							<Field
								id="deploy-image-{definition.name}"
								label={definition.name}
								error={form.fields[`source.images.${definition.name}`]}
							>
								{#snippet children(props)}
									<Input
										{...props}
										value={images[definition.name] ?? ''}
										maxlength={512}
										placeholder="ghcr.io/acme/{definition.name}@sha256:…"
										autocomplete="off"
										autocapitalize="none"
										spellcheck={false}
										class="font-mono text-[13px]"
										oninput={(event) => {
											images[definition.name] = event.currentTarget.value;
											// "Enter at least one" sits on the first field whichever one is filled.
											form.fields = {};
										}}
									/>
								{/snippet}
							</Field>
						{/each}
					</fieldset>
				{/if}
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					disabled={form.pending ||
						loading ||
						definitions.isError ||
						(source === 'images' && services.length === 0)}
				>
					{form.pending ? m.compute_new_submitting() : m.compute_new_submit()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
