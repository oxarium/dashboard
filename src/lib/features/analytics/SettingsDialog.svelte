<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		analyticsKeys,
		analyticsSettingsQuery,
		eraseAnalytics,
		updateAnalyticsSettings,
		validExcludedPath
	} from './api';

	/** Counting on or off, where a day starts, paths to leave out, and erasing what was counted. */
	let {
		open = $bindable(false),
		projectId,
		projectName
	}: { open?: boolean; projectId: string; projectName: string } = $props();

	// Erasing every count is an admin's (humans only); the rest a developer's.
	const admin = $derived(useShell().can('admin'));
	const settings = createQuery(() => ({ ...analyticsSettingsQuery(projectId), enabled: open }));
	let enabled = $state(true);
	let timeZone = $state('');
	let excluded = $state('');
	let loaded = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	$effect(() => {
		if (!open) {
			loaded = false;
			return;
		}
		const server = settings.data;
		if (!server || loaded) return;
		enabled = server.enabled;
		timeZone = server.time_zone;
		excluded = server.excluded_paths.join('\n');
		form.error = undefined;
		form.fields = {};
		loaded = true;
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const paths = excluded
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean);
		const zone = timeZone.trim();
		const errors: Record<string, string> = {};
		if (!zone) errors.time_zone = m.field_required();
		if (paths.length > 20 || !paths.every(validExcludedPath))
			errors.excluded_paths = m.analytics_excluded_invalid();
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			const next = await updateAnalyticsSettings(projectId, {
				enabled,
				time_zone: zone,
				excluded_paths: paths
			});
			queryClient.setQueryData(analyticsKeys.settings(projectId), next);
			void queryClient.invalidateQueries({ queryKey: analyticsKeys.all(projectId) });
			toast.success(m.analytics_settings_saved());
			open = false;
		});
	}

	let eraseOpen = $state(false);
	async function erase(typed: string) {
		await eraseAnalytics(projectId, typed);
		void queryClient.invalidateQueries({ queryKey: analyticsKeys.all(projectId) });
		toast.success(m.analytics_erased());
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.analytics_settings()}</Dialog.Title>
			</Dialog.Header>
			<FormError
				message={form.error ?? (settings.isError ? describeError(settings.error) : undefined)}
			/>
			<div class="flex items-center gap-3">
				<span id="analytics-enabled" class="flex-1 text-sm font-medium">
					{m.analytics_count_visits()}
				</span>
				<Switch
					checked={enabled}
					labelledby="analytics-enabled"
					disabled={!loaded}
					onchange={(next) => (enabled = next)}
				/>
			</div>
			<Field id="analytics-time-zone" label={m.analytics_time_zone()} error={form.fields.time_zone}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={timeZone}
						placeholder="Asia/Jakarta"
						maxlength={64}
						autocomplete="off"
						spellcheck={false}
						disabled={!loaded}
						oninput={() => form.clear('time_zone')}
					/>
				{/snippet}
			</Field>
			<Field
				id="analytics-excluded"
				label={m.analytics_excluded()}
				error={form.fields.excluded_paths}
			>
				{#snippet children(props)}
					<Textarea
						{...props}
						bind:value={excluded}
						rows={3}
						placeholder="/admin"
						spellcheck={false}
						disabled={!loaded}
						class="font-mono text-[13px]"
						oninput={() => form.clear('excluded_paths')}
					/>
				{/snippet}
			</Field>
			<Dialog.Footer class="sm:justify-between">
				{#if admin}
					<Button
						type="button"
						variant="ghost"
						class="text-danger-text"
						onclick={() => (eraseOpen = true)}
					>
						{m.analytics_erase()}
					</Button>
				{:else}
					<span></span>
				{/if}
				<div class="flex flex-col-reverse gap-2 sm:flex-row">
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={!loaded || form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</div>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<TypeToConfirm
	bind:open={eraseOpen}
	title={m.analytics_erase_title({ name: projectName })}
	description={m.analytics_erase_body()}
	name={projectName}
	confirmLabel={m.analytics_erase()}
	onConfirm={erase}
/>
