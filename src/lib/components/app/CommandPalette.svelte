<script lang="ts">
	import { goto } from '$app/navigation';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { signOut } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { serversNav, workspaceNav } from '#lib/features/shell/nav.js';
	import { changeLanguage, getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { theme } from '#lib/theme.svelte.js';
	import type { ResolvedPathname } from '$app/types';
	import { Command as CommandPrimitive } from 'bits-ui';
	import BoxIcon from '@lucide/svelte/icons/box';
	import CornerDownLeftIcon from '@lucide/svelte/icons/corner-down-left';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import ServerIcon from '@lucide/svelte/icons/server';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SunIcon from '@lucide/svelte/icons/sun';
	import UserIcon from '@lucide/svelte/icons/user';
	import VariableIcon from '@lucide/svelte/icons/variable';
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

					{#if ws}
						<Command.Group heading={m.palette_go_to()}>
							{#each nav as item (item.id)}
								<Command.Item
									value="nav-{item.id}"
									keywords={[item.label]}
									onSelect={() => go(item.href)}
								>
									<item.icon aria-hidden="true" />
									{item.label}
								</Command.Item>
							{/each}
						</Command.Group>
					{/if}

					{#if shell.operator}
						<Command.Group heading={m.nav_servers()}>
							{#each serversNav(shell) as item (item.id)}
								<Command.Item
									value={item.id}
									keywords={[m.nav_servers(), item.label]}
									onSelect={() => go(item.href)}
								>
									<ServerIcon aria-hidden="true" />
									{item.label}
								</Command.Item>
							{/each}
						</Command.Group>
					{/if}

					{#if ws && shell.project}
						<Command.Group heading={shell.project.name}>
							{#each shell.environments as env (env.id)}
								<Command.Item
									value="env-{env.id}"
									keywords={[env.name, m.nav_variables()]}
									onSelect={() => go(to.variables(ws.slug, shell.project!.id, env.name))}
								>
									<VariableIcon aria-hidden="true" />
									<span>{m.nav_variables()} · <span class="font-mono">{env.name}</span></span>
									{#if env.kind === 'production'}
										<span class="ml-auto text-xs text-warning-text">{m.env_kind_production()}</span>
									{/if}
								</Command.Item>
							{/each}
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
						<Command.Item
							value="account"
							keywords={[m.nav_account()]}
							onSelect={() => go(to.account())}
						>
							<UserIcon aria-hidden="true" />
							{m.nav_account()}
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
