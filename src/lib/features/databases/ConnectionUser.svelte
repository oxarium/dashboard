<script lang="ts">
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { onDestroy } from 'svelte';
	import { revealCredentials } from './api';
	import GatedButton from './GatedButton.svelte';
	import type { Gate } from './permissions';

	/**
	 * One database user: its name, then its password hidden. The password comes only from the
	 * reveal call (admin+, audited), stays in this component, and is dropped again after a minute
	 * or when the row is hidden or left.
	 */
	let {
		databaseId,
		role,
		user,
		label,
		projectId,
		gate
	}: {
		databaseId: string;
		role: string;
		user: string;
		/** "User · <project>" for a Workspace DB project, "User · app" for a project DB role. */
		label: string;
		projectId: string | null;
		gate: Gate;
	} = $props();

	const HIDE_AFTER_MS = 60_000;
	let secret = $state<string | null>(null);
	let shown = $state(false);
	let busy = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function forget() {
		clearTimeout(timer);
		secret = null;
		shown = false;
	}
	onDestroy(forget);

	async function fetchSecret(): Promise<string | null> {
		if (secret) return secret;
		busy = true;
		try {
			const revealed = await revealCredentials(
				databaseId,
				projectId ? { project_id: projectId } : { role }
			);
			secret = revealed.password;
			clearTimeout(timer);
			timer = setTimeout(forget, HIDE_AFTER_MS);
			return secret;
		} catch (error) {
			toastFailure(error);
			return null;
		} finally {
			busy = false;
		}
	}

	async function toggle() {
		if (shown) return forget();
		if (await fetchSecret()) shown = true;
	}

	let copied = $state(false);
	async function copy() {
		const value = await fetchSecret();
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			// The browser refused the clipboard: show it to copy by hand.
			shown = true;
			return;
		}
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<div class="row min-h-10 gap-3">
	<dt class="w-28 shrink-0 truncate text-gray-11" title={label}>{label}</dt>
	<dd class="flex min-w-0 flex-1 items-center gap-1">
		<span class="min-w-0 truncate font-mono" title={user}>{user}</span>
		<CopyButton
			value={user}
			label={m.db_copy_named({ name: label })}
			variant="ghost"
			size="icon-sm"
		/>
	</dd>
</div>
<div class="row min-h-10 gap-3">
	<dt class="w-28 shrink-0 text-gray-11">{m.field_password()}</dt>
	<dd class="flex min-w-0 flex-1 items-center gap-1">
		{#if shown && secret}
			<span class="min-w-0 truncate font-mono" data-testid="db-password">{secret}</span>
		{:else}
			<span class="min-w-0 truncate font-mono text-gray-11" aria-label={m.db_password_hidden()}>
				••••••••••••
			</span>
		{/if}
		<GatedButton
			{gate}
			variant="ghost"
			size="icon-sm"
			disabled={busy}
			label={shown ? m.password_hide() : m.password_show()}
			onclick={toggle}
		>
			{#if shown}<EyeOffIcon aria-hidden="true" />{:else}<EyeIcon aria-hidden="true" />{/if}
		</GatedButton>
		<GatedButton
			{gate}
			variant="ghost"
			size="icon-sm"
			disabled={busy}
			label={m.db_copy_named({ name: m.field_password() })}
			onclick={copy}
		>
			{#if copied}<CheckIcon aria-hidden="true" />{:else}<CopyIcon aria-hidden="true" />{/if}
		</GatedButton>
	</dd>
</div>
