<script lang="ts">
	import { page } from '$app/state';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import TabNav from '#lib/components/common/TabNav.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AttributesView from '#lib/features/enduser/AttributesView.svelte';
	import SignInView from '#lib/features/enduser/SignInView.svelte';
	import UsersView from '#lib/features/enduser/UsersView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import Icon from '@lucide/svelte/icons/fingerprint-pattern';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const tab = $derived(page.params.tab ?? '');
	const tabs = $derived([
		{ label: m.enduser_tab_users(), href: to.projectAuth(ws.slug, project.id) },
		{ label: m.enduser_tab_signin(), href: to.projectAuth(ws.slug, project.id, 'sign-in') },
		{ label: m.enduser_tab_attributes(), href: to.projectAuth(ws.slug, project.id, 'attributes') }
	]);
	let addingAttribute = $state(false);
</script>

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_auth()}>
		{#snippet actions()}
			{#if tab === 'attributes' && shell.can('admin')}
				<Button onclick={() => (addingAttribute = true)}>{m.enduser_attr_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>
	<TabNav {tabs} label={m.nav_auth()} />

	{#key project.id}
		{#if tab === 'sign-in'}
			<SignInView projectId={project.id} />
		{:else if tab === 'attributes'}
			<AttributesView projectId={project.id} bind:adding={addingAttribute} />
		{:else}
			<UsersView projectId={project.id} />
		{/if}
	{/key}
{/if}
