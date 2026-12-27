<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { ApiError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { createQuery } from '@tanstack/svelte-query';
	import { hasAddress } from './address';
	import ChannelAddress from './ChannelAddress.svelte';
	import {
		RULES,
		alertKeys,
		removeChannel,
		rulesQuery,
		testChannel,
		updateChannel,
		type AlertChannel,
		type AlertRuleName
	} from './api';
	import {
		RULE,
		channelProblem,
		channelStatusView,
		channelTarget,
		tooManyMessages
	} from './labels';

	/**
	 * One place alerts go to: whether it is on, which rules, news and projects it wants, a test
	 * message, and for a Telegram chat that is not linked yet the link to open there. Every
	 * switch applies at once.
	 */
	let {
		workspaceId,
		channel,
		projects,
		onclose
	}: {
		workspaceId: string;
		channel: AlertChannel;
		projects: Project[];
		onclose: () => void;
	} = $props();

	/** Those this server has: it refuses a name it does not know. */
	const known = createQuery(() => rulesQuery(workspaceId));
	const rules = $derived(
		RULES.filter((name) => known.data?.some((rule) => rule.rule === name) ?? true)
	);

	/** Links come from the API: only Telegram's own are shown as links. */
	const link = $derived(channel.link_url?.startsWith('https://t.me/') ? channel.link_url : null);

	let busy = $state(false);
	async function change(body: Parameters<typeof updateChannel>[1]): Promise<boolean> {
		busy = true;
		try {
			await updateChannel(channel.id, body);
			await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
			return true;
		} catch (error) {
			toastFailure(error);
			return false;
		} finally {
			busy = false;
		}
	}

	// The list keys this component by channel, so the first name is the one to start from.
	// svelte-ignore state_referenced_locally
	let name = $state(channel.name);
	const renamed = $derived(name.trim() !== '' && name.trim() !== channel.name);
	async function rename(event: SubmitEvent) {
		event.preventDefault();
		if (renamed) await change({ name: name.trim() });
	}

	/** One of a list that `null` means all of: the last one left turns into "all" again. */
	function toggled<T extends string>(all: readonly T[], chosen: T[] | null, item: T, on: boolean) {
		const next = (chosen ?? [...all]).filter((value) => value !== item);
		if (on) next.push(item);
		return next.length === all.length || next.length === 0
			? null
			: all.filter((value) => next.includes(value));
	}
	const projectIds = $derived(projects.map((project) => project.id));
	/** The rules that this server lists. */
	const known = createQuery(() => rulesQuery(workspaceId));
	const rules = $derived(
		RULES.filter((name) => known.data?.some((rule) => rule.rule === name) ?? true)
	);
	const problem = $derived(channelProblem(channel));

	let testing = $state(false);
	async function test() {
		testing = true;
		try {
			const result = await testChannel(channel.id);
			if (result.delivered) toast.success(m.alert_test_sent());
			else toast.error(m.alert_test_failed());
			// What went wrong, or that it is over, stands in the panel.
			await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
		} catch (error) {
			// The pace of messages is not a failure: a plain note, with when to try again.
			if (error instanceof ApiError && error.code === 'rate_limited')
				toast.message(tooManyMessages(error));
			else toastFailure(error);
		} finally {
			testing = false;
		}
	}

	let removeOpen = $state(false);
</script>

<Inspector title={channel.name} {onclose}>
	<div class="grid gap-6 text-sm">
		<div class="grid gap-2">
			<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
				<StatusBadge view={channelStatusView(channel)} />
				<span class="min-w-0 break-words text-gray-11">{channelTarget(channel)}</span>
			</div>
			{#if problem}<p class="text-danger-text">{problem}</p>{/if}
			{#if channel.status === 'pending' && channel.type === 'email'}
				<p class="text-gray-11">{m.alert_channel_confirm()}</p>
			{/if}
			{#if link}
				<p>{m.alert_channel_link()}</p>
				<div class="flex items-center gap-2">
					<a
						href={link}
						target="_blank"
						rel="noreferrer"
						class="min-w-0 truncate rounded-sm font-mono text-[13px] underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{link}
					</a>
					<CopyButton value={link} size="icon-sm" variant="ghost" />
				</div>
			{/if}
		</div>

		<div class="flex items-center gap-3">
			<span id="channel-enabled" class="flex-1 font-medium">{m.alert_channel_send()}</span>
			<Switch
				checked={channel.enabled}
				disabled={busy}
				labelledby="channel-enabled"
				onchange={(next) => change({ enabled: next })}
			/>
		</div>

		<form onsubmit={rename} novalidate class="grid gap-1.5">
			<Label for="channel-rename">{m.field_name()}</Label>
			<div class="flex gap-2">
				<Input id="channel-rename" bind:value={name} maxlength={60} autocomplete="off" />
				{#if renamed}
					<Button type="submit" variant="outline" disabled={busy}>{m.action_save()}</Button>
				{/if}
			</div>
		</form>

		{#if hasAddress(channel)}
			<ChannelAddress {workspaceId} {channel} />
		{/if}

		<fieldset class="grid gap-2.5" disabled={busy}>
			<legend class="mb-2.5 font-medium">{m.alert_tab_rules()}</legend>
			{#each rules as rule (rule)}
				<label class="flex cursor-pointer items-center gap-2.5">
					<Checkbox
						checked={channel.rules === null || channel.rules.includes(rule)}
						onCheckedChange={(next) =>
							change({
								rules: toggled<AlertRuleName>(rules, channel.rules, rule, next === true)
							})}
					/>
					{RULE[rule]()}
				</label>
			{/each}
		</fieldset>

		<fieldset class="grid gap-2.5" disabled={busy}>
			<legend class="mb-2.5 font-medium">{m.alert_news()}</legend>
			<label class="flex cursor-pointer items-center gap-2.5">
				<Checkbox
					checked={channel.deployments}
					onCheckedChange={(next) => change({ deployments: next === true })}
				/>
				{m.alert_news_deployments()}
			</label>
			<label class="flex cursor-pointer items-center gap-2.5">
				<Checkbox
					checked={channel.approvals}
					onCheckedChange={(next) => change({ approvals: next === true })}
				/>
				{m.alert_news_approvals()}
			</label>
		</fieldset>

		{#if projects.length > 1}
			<fieldset class="grid gap-2.5" disabled={busy}>
				<legend class="mb-2.5 font-medium">{m.nav_projects()}</legend>
				{#each projects as project (project.id)}
					<label class="flex cursor-pointer items-center gap-2.5">
						<Checkbox
							checked={channel.project_ids === null || channel.project_ids.includes(project.id)}
							onCheckedChange={(next) =>
								change({
									project_ids: toggled(projectIds, channel.project_ids, project.id, next === true)
								})}
						/>
						{project.name}
					</label>
				{/each}
			</fieldset>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" disabled={testing} onclick={test}>{m.alert_test_send()}</Button>
		<Button variant="ghost" class="ml-auto text-danger-text" onclick={() => (removeOpen = true)}>
			{m.action_remove()}
		</Button>
	{/snippet}
</Inspector>

<ConfirmDialog
	bind:open={removeOpen}
	title={m.alert_channel_remove_title({ name: channel.name })}
	confirmLabel={m.action_remove()}
	onConfirm={async () => {
		await removeChannel(channel.id);
		await queryClient.invalidateQueries({ queryKey: alertKeys.channels(workspaceId) });
		toast.success(m.alert_channel_removed());
		onclose();
	}}
/>
