<script lang="ts">
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { signOut } from '#lib/features/auth/session.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { changeLanguage, getLocale, LANGUAGES } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Locale } from '#lib/paraglide/runtime.js';
	import { to } from '#lib/routes.js';
	import { theme, type ThemePreference } from '#lib/theme.svelte.js';
	import LogOutIcon from '@lucide/svelte/icons/log-out';
	import {
		ACCOUNT_CARD,
		ACCOUNT_TRIGGER,
		accountCard,
		accountCardLabel,
		initialsMark,
		named
	} from './triggers.svelte';

	/** `card`: the wide trigger at the foot of the sidebar; otherwise the round mark. */
	let { open = $bindable(false), card = false }: { open?: boolean; card?: boolean } = $props();
	const shell = useShell();
	const themes: { value: ThemePreference; label: () => string }[] = [
		{ value: 'system', label: m.theme_system },
		{ value: 'light', label: m.theme_light },
		{ value: 'dark', label: m.theme_dark }
	];
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger
		class={card ? ACCOUNT_CARD : ACCOUNT_TRIGGER}
		aria-label={card
			? accountCardLabel(m.account_menu(), shell.account.name, shell.account.email)
			: named(m.account_menu(), shell.account.name)}
	>
		{#if card}
			{@render accountCard(shell.account.name, shell.account.email)}
		{:else}
			{@render initialsMark(shell.account.name)}
		{/if}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align={card ? 'start' : 'end'} side={card ? 'top' : 'bottom'} class="w-60">
		<DropdownMenu.Label class="grid gap-0.5 px-1.5 py-1.5 font-normal">
			<span class="truncate text-sm font-medium">{shell.account.name}</span>
			<span class="truncate text-xs text-gray-11">{shell.account.email}</span>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => goto(to.account())}>{m.nav_profile()}</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={() => goto(to.security())}>{m.nav_security()}</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={() => goto(to.sessions())}>{m.nav_sessions()}</DropdownMenu.Item>
		{#if shell.operator}
			<DropdownMenu.Separator />
			<!-- The hosted edition's operators have the admin console; a self-hosted one, the server. -->
			<DropdownMenu.Item onSelect={() => goto(shell.cloud ? to.adminWorkspaces() : to.servers())}>
				{shell.cloud ? m.nav_admin_console() : m.nav_server()}
			</DropdownMenu.Item>
		{/if}
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.theme_label()}</DropdownMenu.GroupHeading>
			<DropdownMenu.RadioGroup
				value={theme.preference}
				onValueChange={(value) => theme.set(value as ThemePreference)}
			>
				{#each themes as option (option.value)}
					<DropdownMenu.RadioItem value={option.value} closeOnSelect={false}>
						{option.label()}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.GroupHeading>{m.language_label()}</DropdownMenu.GroupHeading>
			<DropdownMenu.RadioGroup
				value={getLocale()}
				onValueChange={(value) => changeLanguage(value as Locale)}
			>
				{#each LANGUAGES as language (language.locale)}
					<DropdownMenu.RadioItem value={language.locale}>
						<span lang={language.locale}>{language.label}</span>
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => signOut()}>
			<LogOutIcon aria-hidden="true" />
			{m.action_sign_out()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
