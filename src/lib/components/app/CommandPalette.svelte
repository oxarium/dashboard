<script lang="ts">
	import { goto } from '$app/navigation';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { signOut } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import {
		accountNav,
		projectNav,
		serversNav,
		workspaceNav,
		type NavItem
	} from '#lib/features/shell/nav.js';
	import { changeLanguage, getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { theme } from '#lib/theme.svelte.js';
	import type { ResolvedPathname } from '$app/types';
	import { Command as CommandPrimitive } from 'bits-ui';
	import NavIcon from './NavIcon.svelte';
	import BoxIcon from '@lucide/svelte/icons/box';
	import CornerDownLeftIcon from '@lucide/svelte/icons/corner-down-left';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	/** Jump anywhere, or start a common action. Opened with ⌘K / Ctrl+K (see AppShell). */
	let { open = $bindable(false) }: { open?: boolean } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace);
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws?.id ?? ''),
		enabled: open && Boolean(ws) && shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
	const nav = $derived(workspaceNav(shell));

	let search = $state('');

	function run(action: () => unknown) {
		open = false;
		search = '';
		void action();
	}

	const go = (href: ResolvedPathname) => run(() => goto(href));
</script>

<!-- An area, then each of its pages: every page of the app is one line here. -->
{#snippet places(items: NavItem[], prefix: string, context: string)}
	{#each items as item (item.id)}
		<Command.Item
			value="{prefix}-{item.id}"
			keywords={[item.label, context]}
			onSelect={() => go(item.href)}
		>
			<NavIcon name={item.icon} />
			{item.label}
			{#if item.key}<Command.Shortcut class="uppercase">G {item.key}</Command.Shortcut>{/if}
		</Command.Item>
		{#each (item.pages ?? []).flatMap((group) => group.pages).slice(1) as sub (sub.id)}
			<Command.Item
				value="{prefix}-{sub.id}"
				keywords={[item.label, sub.label, context]}
				onSelect={() => go(sub.href)}
			>
				<NavIcon name={item.icon} />
				<span class="text-gray-11">{item.label}</span>
				<span class="text-gray-8" aria-hidden="true">/</span>
				{sub.label}
			</Command.Item>
		{/each}
	{/each}
{/snippet}

<Dialog.Root bind:open onOpenChange={(value) => !value && (search = '')}>
	<Dialog.Content
		class="top-[20%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg"
		showCloseButton={false}
	>
		<Dialog.Title class="sr-only">{m.palette_title()}</Dialog.Title>
		<CommandPrimitive.Root loop class="flex max-h-[min(480px,70dvh)] flex-col">
			<div class="flex items-center gap-2 border-b px-3">
				<SearchIcon class="size-4 shrink-0 text-gray-11" aria-hidden="true" />
				<CommandPrimitive.Input
					bind:value={search}
					placeholder={m.palette_placeholder()}
					class="h-11 w-full bg-transparent text-base outline-none placeholder:text-placeholder"
				/>
			</div>
			<CommandPrimitive.List class="overflow-y-auto p-1.5">
				<CommandPrimitive.Viewport>
					<CommandPrimitive.Empty class="px-3 py-6 text-center text-sm text-gray-11">
						{m.palette_empty()}
					</CommandPrimitive.Empty>

					{#if ws && shell.project}
						<Command.Group heading={shell.project.name}>
							{@render places(projectNav(shell), 'project', shell.project.name)}
						</Command.Group>
					{/if}

					{#if ws}
						<Command.Group heading={ws.name}>
							{@render places(nav, 'workspace', ws.name)}
						</Command.Group>
					{/if}

					{#if shell.operator}
						<Command.Group heading={m.nav_servers()}>
							{@render places(serversNav(shell), 'servers', m.nav_servers())}
						</Command.Group>
					{/if}

					{#if ws && projectList.length > 0}
						<Command.Group heading={m.nav_projects()}>
							{#each projectList as project (project.id)}
								<Command.Item
									value="project-{project.id}"
									keywords={[project.name, project.slug]}
									onSelect={() => go(to.project(ws.slug, project.id))}
								>
									<BoxIcon aria-hidden="true" />
									{project.name}
								</Command.Item>
							{/each}
						</Command.Group>
					{/if}

					<Command.Group heading={m.nav_account()}>
						{@render places(accountNav(), 'account', m.nav_account())}
					</Command.Group>

					<Command.Group heading={m.palette_actions()}>
						{#if ws && shell.has('projects') && shell.can('developer')}
							<Command.Item
								value="create-project"
								onSelect={() => go(withQuery(to.projects(ws.slug), { create: '1' }))}
							>
								<PlusIcon aria-hidden="true" />
								{m.projects_create()}
							</Command.Item>
						{/if}
						{#if ws && shell.project && shell.environment && shell.can('developer')}
							<Command.Item
								value="set-variable"
								onSelect={() =>
									go(
										withQuery(to.variables(ws.slug, shell.project!.id, shell.environment!.name), {
											set: '1'
										})
									)}
							>
								<PlusIcon aria-hidden="true" />
								{m.variables_add()}
							</Command.Item>
						{/if}
						{#if ws && shell.has('members') && shell.can('admin')}
							<Command.Item
								value="invite-member"
								onSelect={() => go(withQuery(to.members(ws.slug), { invite: '1' }))}
							>
								<PlusIcon aria-hidden="true" />
								{m.members_invite()}
							</Command.Item>
						{/if}
						{#if shell.operator}
							<Command.Item
								value="add-server"
								keywords={[m.nav_servers(), 'node', 'join']}
								onSelect={() => go(to.addServer())}
							>
								<PlusIcon aria-hidden="true" />
								{m.servers_add()}
							</Command.Item>
						{/if}
						{#if ws && shell.has('tokens') && shell.can('admin')}
							<Command.Item
								value="create-token"
								onSelect={() => go(withQuery(to.tokens(ws.slug), { create: '1' }))}
							>
								<PlusIcon aria-hidden="true" />
								{m.tokens_create()}
							</Command.Item>
						{/if}
						<Command.Item
							value="toggle-theme"
							keywords={[m.theme_label(), m.theme_dark(), m.theme_light()]}
							onSelect={() => run(() => theme.set(theme.resolved === 'dark' ? 'light' : 'dark'))}
						>
							{#if theme.resolved === 'dark'}
								<SunIcon aria-hidden="true" />
								{m.palette_theme_light()}
							{:else}
								<MoonIcon aria-hidden="true" />
								{m.palette_theme_dark()}
							{/if}
						</Command.Item>
						<Command.Item
							value="toggle-language"
							keywords={['language', 'bahasa']}
							onSelect={() => run(() => changeLanguage(getLocale() === 'id' ? 'en' : 'id'))}
						>
							<LanguagesIcon aria-hidden="true" />
							{getLocale() === 'id' ? 'Switch to English' : 'Ganti ke Bahasa Indonesia'}
						</Command.Item>
						<Command.Item value="sign-out" onSelect={() => run(signOut)}>
							<LogOutIcon aria-hidden="true" />
							{m.action_sign_out()}
						</Command.Item>
					</Command.Group>
				</CommandPrimitive.Viewport>
			</CommandPrimitive.List>
			<div class="flex items-center gap-3 border-t px-3 py-2 text-xs text-gray-11">
				<span class="inline-flex items-center gap-1">
					<CornerDownLeftIcon class="size-3" aria-hidden="true" />{m.palette_hint_open()}
				</span>
				<span>esc {m.palette_hint_close()}</span>
			</div>
		</CommandPrimitive.Root>
	</Dialog.Content>
</Dialog.Root>
