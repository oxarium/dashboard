<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import {
		githubAppKey,
		githubAppQuery,
		MANIFEST_ACTION,
		registerGithubApp,
		removeGithubApp
	} from '#lib/features/compute/github-app.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import FolderGitIcon from '@lucide/svelte/icons/folder-git-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';

	/**
	 * The instance's own GitHub App. Registering is GitHub's manifest flow: the form below goes to
	 * the API, whose hand-off page carries the manifest to github.com; GitHub sends the operator
	 * back here with a code, which the API exchanges for the app's credentials.
	 */
	const app = createQuery(() => githubAppQuery());

	let finishing = $state(false);
	// Read every part of the query each time: it only reports changes of what was read, and a
	// `finishing ||` in front would keep the data unread until after it changed.
	const view = $derived.by(() => {
		const { isPending, isError, data } = app;
		if (finishing || isPending) return 'loading';
		if (isError) return 'error';
		return data ? 'registered' : 'none';
	});
	let returnFailed = $state(false);
	let removing = $state(false);

	onMount(async () => {
		const code = page.url.searchParams.get('code');
		const state = page.url.searchParams.get('state');
		if (!code || !state) return;
		finishing = true;
		try {
			// The read that started with the page may answer from before the registration and
			// land on top of it: drop it, the registration's answer is the app.
			await queryClient.cancelQueries({ queryKey: githubAppKey });
			queryClient.setQueryData(githubAppKey, await registerGithubApp(code, state));
			toast.success(m.github_app_registered());
		} catch {
			returnFailed = true;
			void app.refetch();
		} finally {
			finishing = false;
			// The code worked once: take it out of the address bar.
			await goto(to.serversGithub(), { replaceState: true });
		}
	});

	async function remove(typed: string) {
		await removeGithubApp(typed);
		queryClient.setQueryData(githubAppKey, null);
		toast.success(m.github_app_removed());
	}

	/** Only an https address is shown as a link (GitHub, or the instance's GitHub Enterprise). */
	const appUrl = $derived.by(() => {
		try {
			const url = new URL(app.data?.html_url ?? '');
			return url.protocol === 'https:' ? url.href : null;
		} catch {
			return null;
		}
	});
</script>

<PageHeader title="GitHub" />

<div class="grid max-w-2xl gap-6">
	{#if view === 'loading'}
		<div class="flex items-center gap-4 card p-5" aria-busy="true">
			<Skeleton class="size-10 rounded-lg" />
			<div class="grid flex-1 gap-2">
				<Skeleton class="h-4 w-40" />
				<Skeleton class="h-3.5 w-56" />
			</div>
			{#if finishing}<p class="sr-only" role="status">{m.github_app_finishing()}</p>{/if}
		</div>
	{:else if view === 'error'}
		<QueryError error={app.error} retry={() => app.refetch()} />
	{:else if view === 'none' || !app.data}
		<section class="grid gap-4 card p-5" aria-labelledby="github-app-none">
			{#if returnFailed}<FormError message={m.github_app_return_failed()} />{/if}
			<div class="flex flex-wrap items-center gap-4">
				<span
					class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-gray-3 text-gray-11"
				>
					<FolderGitIcon class="size-5" aria-hidden="true" />
				</span>
				<div class="grid min-w-48 flex-1 gap-0.5">
					<h2 id="github-app-none" class="text-base font-semibold">{m.github_app_none()}</h2>
					<p class="text-sm text-gray-11">{m.github_app_none_note()}</p>
				</div>
				<form method="post" action={MANIFEST_ACTION}>
					<Button type="submit">
						{m.github_app_register()}
						<ExternalLinkIcon aria-hidden="true" />
					</Button>
				</form>
			</div>
		</section>
	{:else}
		<section class="card" aria-labelledby="github-app">
			<div class="flex flex-wrap items-center gap-4 p-5">
				<span
					class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-subtle text-accent-text"
				>
					<FolderGitIcon class="size-5" aria-hidden="true" />
				</span>
				<h2 id="github-app" class="min-w-0 flex-1 font-mono text-[15px] font-medium wrap-anywhere">
					{app.data.slug}
				</h2>
				{#if appUrl}
					<Button
						variant="outline"
						size="sm"
						href={appUrl}
						target="_blank"
						rel="noopener noreferrer"
					>
						{m.github_app_open()}
						<ExternalLinkIcon aria-hidden="true" />
					</Button>
				{/if}
			</div>
			<dl class="grid grid-cols-2 border-t border-line text-sm">
				<div class="grid gap-0.5 border-r border-line px-5 py-3.5">
					<dt class="text-[13px] text-gray-11">{m.github_app_id()}</dt>
					<dd class="font-mono tabular-nums">{app.data.app_id}</dd>
				</div>
				<div class="grid gap-0.5 px-5 py-3.5">
					<dt class="text-[13px] text-gray-11">{m.github_app_registered_at()}</dt>
					<dd><RelativeTime iso={app.data.registered_at} /></dd>
				</div>
			</dl>
		</section>

		<section class="card border-danger/40" aria-labelledby="github-app-danger">
			<div class="flex flex-wrap items-center gap-4 p-5">
				<div class="grid flex-1 gap-1">
					<h2 id="github-app-danger" class="text-base font-semibold">
						{m.github_app_remove_title()}
					</h2>
					<p class="text-sm text-gray-11">{m.github_app_remove_body()}</p>
				</div>
				<Button variant="destructive" onclick={() => (removing = true)}>
					{m.github_app_remove_action()}
				</Button>
			</div>
		</section>

		<TypeToConfirm
			bind:open={removing}
			title={m.github_app_remove_title()}
			description={m.github_app_remove_body()}
			name={app.data.slug}
			confirmLabel={m.github_app_remove_action()}
			onConfirm={remove}
		/>
	{/if}
</div>
