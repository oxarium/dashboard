<script lang="ts">
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { goto } from '$app/navigation';
	import { describeError, hasCode, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import UserXIcon from '@lucide/svelte/icons/user-x';
	import UserAccess from '#lib/features/billing/UserAccess.svelte';
	import UserBalances from '#lib/features/ledger/UserBalances.svelte';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		attributesQuery,
		authKeys,
		deleteUser,
		exportUser,
		revokeSessions,
		setUserAttributes,
		setUserBanned,
		userQuery,
		type AttributeValue
	} from './api';
	import BanDialog from './BanDialog.svelte';
	import { ATTRIBUTE_TYPE, METHOD, valueLabel, valueProblemText } from './labels';
	import ValueInput from './ValueInput.svelte';
	import { parseValue, rulesText, valueText } from './values';

	/** One person who signs in to this project's app: who they are, their attributes, where else. */
	let { projectId, userId }: { projectId: string; userId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	// Attributes are a developer's to set; banning, signing out and erasing are an admin's.
	const admin = $derived(shell.can('admin'));
	const mayEdit = $derived(shell.can('developer'));
	const back = $derived(to.projectAuth(ws, projectId));
	/** A person is addressed under their workspace. */
	const ref = $derived({ workspaceId: shell.workspace?.id ?? '', userId, projectId });

	const user = createQuery(() => userQuery(ref));
	const attributes = createQuery(() => attributesQuery(projectId));
	const data = $derived(user.data);
	const name = $derived(data ? (data.name ?? data.email) : '');

	// The form holds text; what was typed for one person must not leak to the next.
	let drafts = $state<Record<string, string>>({});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const stored = (key: string) => valueText(data?.attributes[key]);
	const draft = (key: string) => drafts[key] ?? stored(key);
	const dirty = $derived(Object.keys(drafts).some((key) => drafts[key] !== stored(key)));

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		const changes: Record<string, AttributeValue> = {};
		for (const attribute of attributes.data ?? []) {
			if (draft(attribute.name) === stored(attribute.name)) continue;
			const parsed = parseValue(attribute, draft(attribute.name));
			if (parsed.ok) changes[attribute.name] = parsed.value;
			else errors[attribute.name] = valueProblemText(parsed.problem, attribute.validation);
		}
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			queryClient.setQueryData(
				authKeys.user(projectId, userId),
				await setUserAttributes(ref, changes)
			);
			drafts = {};
			// A list filtered by attribute may now be different.
			void queryClient.invalidateQueries({ queryKey: [...authKeys.all(projectId), 'users'] });
			toast.success(m.enduser_user_saved());
		});
	}

	let banOpen = $state(false);
	let deleteOpen = $state(false);
	let lifting = $state(false);
	const refresh = () => queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });

	async function ban(reason: string) {
		if (!data) return;
		const { held } = await setUserBanned(ref, { banned: true, reason });
		void refresh();
		if (held) toast.info(m.enduser_held());
		else toast.success(m.enduser_banned_toast({ email: data.email }));
	}
	async function unban() {
		if (!data) return;
		lifting = true;
		try {
			const { held } = await setUserBanned(ref, { banned: false });
			void refresh();
			if (held) toast.info(m.enduser_held());
			else toast.success(m.enduser_unbanned_toast({ email: data.email }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			lifting = false;
		}
	}
	async function erase(typed: string) {
		if (!data) return;
		await deleteUser(ref, typed);
		toast.success(m.enduser_deleted_toast({ email: data.email }));
		await goto(back, { replaceState: true });
		void refresh();
	}

	let signOutOpen = $state(false);
	async function signOut() {
		if (!data) return;
		await revokeSessions(ref);
		void user.refetch();
		toast.success(m.enduser_signed_out_toast({ email: data.email }));
	}

	// Everything stored about the person, as a file (UU PDP: the right to a copy).
	let exporting = $state(false);
	async function download() {
		if (!data) return;
		exporting = true;
		try {
			const text = JSON.stringify(await exportUser(ref), null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
			const link = document.createElement('a');
			link.href = url;
			link.download = `user-${data.id}.json`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			toast.success(m.enduser_exported_toast({ email: data.email }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			exporting = false;
		}
	}
	const sessionsText = (count: number) =>
		count === 0
			? m.enduser_sessions_none()
			: count === 1
				? m.enduser_sessions_one()
				: m.enduser_sessions_open({ count });
</script>

<svelte:head><title>{name || m.enduser_tab_users()}</title></svelte:head>

<a
	href={back}
	class="mb-4 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<ChevronLeftIcon class="size-4" aria-hidden="true" />
	{m.enduser_user_back()}
</a>

{#if user.isPending}
	<div class="flex items-center gap-4" aria-busy="true">
		<Skeleton class="size-14 rounded-full" />
		<div class="grid gap-2"><Skeleton class="h-6 w-48" /><Skeleton class="h-4 w-64" /></div>
	</div>
	<Skeleton class="mt-8 h-48 max-w-2xl rounded-xl" />
{:else if user.isError && hasCode(user.error, 'not_found')}
	<EmptyState title={m.enduser_user_missing()} icon={UserXIcon}>
		{#snippet action()}
			<Button href={back} variant="outline">{m.enduser_user_back()}</Button>
		{/snippet}
	</EmptyState>
{:else if user.isError}
	{#if notOnServer(user.error)}
		<WaitingForBackend name={m.enduser_tab_users()} />
	{:else}
		<QueryError error={user.error} retry={() => user.refetch()} />
	{/if}
{:else if data}
	<header class="mb-8 flex flex-wrap items-center gap-x-4 gap-y-4">
		<Monogram
			{name}
			seed={data.id}
			class={cn('size-14 shrink-0 text-xl', data.status === 'banned' && 'grayscale')}
		/>
		<div class="grid min-w-0 flex-[1_1_14rem] gap-0.5">
			<div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
				<h1 class="min-w-0 text-2xl font-semibold wrap-anywhere">{name}</h1>
				{#if data.status === 'banned'}
					<span
						class="rounded-md bg-danger-subtle px-1.5 py-0.5 text-xs font-medium text-danger-text"
					>
						{m.enduser_status_banned()}
					</span>
				{/if}
			</div>
			<p class="flex flex-wrap gap-x-2 gap-y-0.5 text-sm text-gray-11">
				{#if data.name}
					<span class="wrap-anywhere">{data.email}</span>
					<span aria-hidden="true">·</span>
				{/if}
				<span>{data.methods.map((method) => METHOD[method]()).join(', ')}</span>
				<span aria-hidden="true">·</span>
				<span>
					{m.enduser_user_joined({ date: shortDate(data.joined_at ?? data.created_at) })}
				</span>
				{#if !data.email_verified}
					<span aria-hidden="true">·</span>
					<span class="text-warning-text">{m.enduser_unverified()}</span>
				{/if}
			</p>
			{#if data.status === 'banned' && data.banned_reason}
				<p class="text-sm wrap-anywhere text-danger-text">
					{m.enduser_banned_for({ reason: data.banned_reason })}
				</p>
			{/if}
		</div>
		{#if admin}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" disabled={exporting} onclick={download}>
					<DownloadIcon aria-hidden="true" />
					{m.enduser_export()}
				</Button>
				{#if data.status === 'banned'}
					<Button variant="outline" disabled={lifting} onclick={unban}>{m.enduser_unban()}</Button>
				{:else}
					<Button variant="outline" onclick={() => (banOpen = true)}>{m.enduser_ban()}</Button>
				{/if}
				<Button variant="outline" class="text-danger-text" onclick={() => (deleteOpen = true)}>
					{m.enduser_delete()}
				</Button>
			</div>
		{/if}
	</header>

	<div class="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
		<div class="grid gap-8">
			<section class="card" aria-labelledby="user-attributes">
				<h2 id="user-attributes" class="px-5 pt-5 pb-3 text-base font-semibold">
					{m.enduser_tab_attributes()}
				</h2>
				{#if attributes.isPending}
					<div class="grid gap-3 border-t border-line px-5 py-4" aria-busy="true">
						<Skeleton class="h-8" /><Skeleton class="h-8" />
					</div>
				{:else if attributes.isError}
					<div class="border-t border-line p-5">
						{#if notOnServer(attributes.error)}
							<WaitingForBackend name={m.enduser_tab_attributes()} />
						{:else}
							<QueryError error={attributes.error} retry={() => attributes.refetch()} />
						{/if}
					</div>
				{:else if attributes.data.length === 0}
					<div
						class="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4 text-sm text-gray-11"
					>
						<span class="flex-1">{m.enduser_user_no_attributes()}</span>
						{#if mayEdit}
							<Button
								href={to.projectAuth(ws, projectId, 'attributes')}
								variant="outline"
								size="sm"
							>
								{m.enduser_user_define()}
							</Button>
						{/if}
					</div>
				{:else}
					<form bind:this={formEl} onsubmit={save} novalidate>
						{#if form.error}
							<div class="border-t border-line px-5 pt-4"><FormError message={form.error} /></div>
						{/if}
						{#each attributes.data as attribute (attribute.id)}
							{@const id = `user-attribute-${attribute.name}`}
							{@const error = form.fields[attribute.name]}
							<div
								class="grid items-start gap-x-4 gap-y-1.5 border-t border-line px-5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]"
							>
								<label for={id} class="grid gap-0.5 sm:pt-1.5">
									<span class="font-mono text-[13px] font-medium">{attribute.name}</span>
									<span class="text-[13px] text-gray-11">
										{[
											ATTRIBUTE_TYPE[attribute.type](),
											rulesText(attribute.type, attribute.validation)
										]
											.filter(Boolean)
											.join(' · ')}
									</span>
								</label>
								{#if mayEdit}
									<div class="grid gap-1.5">
										<ValueInput
											{id}
											{attribute}
											disabled={form.pending}
											aria-invalid={error ? true : undefined}
											aria-describedby={error ? `${id}-error` : undefined}
											onchange={() => form.clear(attribute.name)}
											bind:value={
												() => draft(attribute.name), (next) => (drafts[attribute.name] = next)
											}
										/>
										<FieldError id="{id}-error" message={error} />
									</div>
								{:else}
									<p {id} class="text-sm wrap-anywhere sm:pt-1.5 sm:text-right">
										{valueLabel(data.attributes[attribute.name]) || '—'}
									</p>
								{/if}
							</div>
						{/each}
						{#if mayEdit}
							<div class="flex justify-end border-t border-line px-5 py-3">
								<Button type="submit" disabled={!dirty || form.pending}>
									{form.pending ? m.state_saving() : m.action_save()}
								</Button>
							</div>
						{/if}
					</form>
				{/if}
			</section>
			{#if shell.has('billing')}
				<UserAccess {projectId} {userId} email={data.email} />
			{/if}
			{#if shell.has('ledger') && shell.can('developer')}
				<UserBalances {projectId} {userId} email={data.email} />
			{/if}
		</div>

		<div class="grid gap-8">
			<section class="card" aria-labelledby="user-sessions">
				<div class="flex flex-wrap items-center gap-3 p-5">
					<div class="grid flex-1 gap-0.5">
						<h2 id="user-sessions" class="text-base font-semibold">{m.enduser_sessions()}</h2>
						<p class="text-sm text-gray-11">{sessionsText(data.sessions)}</p>
					</div>
					{#if admin && data.sessions > 0}
						<Button variant="outline" size="sm" onclick={() => (signOutOpen = true)}>
							{m.enduser_sign_out()}
						</Button>
					{/if}
				</div>
			</section>

			<section class="card" aria-labelledby="user-projects">
				<h2 id="user-projects" class="px-5 pt-5 pb-3 text-base font-semibold">
					{m.enduser_col_projects()}
				</h2>
				<ul aria-labelledby="user-projects">
					{#each data.used_projects as used (used.id)}
						<li class="flex items-center gap-3 border-t border-line px-5 py-3">
							<Monogram name={used.name} seed={used.id} class="size-8 shrink-0 text-[13px]" />
							<div class="grid min-w-0 flex-1 leading-tight">
								{#if used.id === projectId}
									<span class="truncate text-sm font-medium">{used.name}</span>
								{:else}
									<a
										href={to.projectAuth(ws, used.id)}
										class="w-fit max-w-full truncate rounded text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
									>
										{used.name}
									</a>
								{/if}
								<span class="text-[13px] text-gray-11">
									{m.enduser_user_first_opened()}
									{shortDate(used.joined_at)}
									{#if used.last_seen_at}
										· {m.enduser_user_seen().toLowerCase()}
										<RelativeTime iso={used.last_seen_at} />
									{/if}
								</span>
							</div>
						</li>
					{/each}
				</ul>
			</section>
		</div>
	</div>

	<BanDialog bind:open={banOpen} email={data.email} onBan={ban} />
	<ConfirmDialog
		bind:open={signOutOpen}
		tone="default"
		title={m.enduser_sign_out_title({ email: data.email })}
		description={m.enduser_sign_out_body()}
		confirmLabel={m.enduser_sign_out()}
		onConfirm={signOut}
	/>
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: data.email })}
		description={m.enduser_delete_body()}
		name={data.email}
		confirmLabel={m.enduser_delete()}
		onConfirm={erase}
	/>
{/if}
