<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { DbRole, DbSessionCreated } from '#lib/api/types.js';
	import { DB_ROLES } from './constants';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { createSession } from './api';
	import { useDatabase } from './context.svelte';
	import { tunnelCommand, tunnelUrl, TUNNEL_PORT } from './tunnel';

	/**
	 * Temporary login: pick a role and a duration, then the password is shown once, with the URL
	 * ready for `oxa db tunnel`. The password lives only in this dialog and is dropped on close.
	 */
	let { open = $bindable(false) }: { open?: boolean } = $props();
	const database = useDatabase();

	const DURATIONS = [
		{ seconds: 900, label: () => m.db_minutes({ count: 15 }) },
		{ seconds: 3600, label: () => m.db_hours({ count: 1 }) },
		{ seconds: 14_400, label: () => m.db_hours({ count: 4 }) },
		{ seconds: 28_800, label: () => m.db_hours({ count: 8 }) }
	];

	let role = $state<DbRole>('readonly');
	let ttl = $state(3600);
	let pending = $state(false);
	let error = $state<string>();
	let created = $state<DbSessionCreated | null>(null);

	const gateFor = (value: DbRole) =>
		database.gate(value === 'readonly' ? 'session_readonly' : 'session_write');

	$effect(() => {
		if (!open) {
			// The password is never kept once the dialog is closed.
			created = null;
			error = undefined;
			role = 'readonly';
			ttl = 3600;
		}
	});
	onDestroy(
		onClientReset(() => {
			created = null;
			open = false;
		})
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending || !gateFor(role).allowed) return;
		pending = true;
		error = undefined;
		try {
			const result = await createSession(database.db.id, role, ttl);
			if (result.kind === 'pending') {
				toast.info(m.db_change_pending());
				open = false;
				return;
			}
			created = result.value;
			void queryClient.invalidateQueries({ queryKey: dbKeys.sessions(database.db.id) });
		} catch (err) {
			error = describeError(err);
		} finally {
			pending = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		{#if created}
			<Dialog.Header>
				<Dialog.Title>{m.db_login_created_title()}</Dialog.Title>
				<Dialog.Description class="text-warning-text">{m.secret_shown_once()}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-4" data-testid="db-login-created">
				<div class="grid gap-1.5">
					<p class="text-sm font-medium">{m.db_login_url()}</p>
					<SecretValue
						value={tunnelUrl(created.username, created.password)}
						label={m.db_login_url()}
					/>
				</div>
				<div class="grid gap-1.5">
					<p class="text-sm font-medium">{m.db_login_password()}</p>
					<SecretValue value={created.password} label={m.db_login_password()} />
				</div>
				{#if database.envName}
					{@const command = tunnelCommand(database.envName, TUNNEL_PORT)}
					<div class="grid gap-1.5">
						<p class="text-sm font-medium">{m.db_login_tunnel()}</p>
						<div class="flex items-stretch gap-2">
							<code
								class="min-w-0 flex-1 rounded-lg border bg-gray-2 px-2.5 py-1.5 font-mono text-[13px] leading-5 break-all"
							>
								{command}
							</code>
							<CopyButton value={command} />
						</div>
					</div>
				{/if}
			</div>
			<Dialog.Footer>
				<Button onclick={() => (open = false)}>{m.action_done()}</Button>
			</Dialog.Footer>
		{:else}
			<form class="grid gap-4" onsubmit={submit}>
				<Dialog.Header>
					<Dialog.Title>{m.db_login_created_title()}</Dialog.Title>
				</Dialog.Header>
				<fieldset class="grid gap-1.5">
					<legend class="mb-1.5 text-sm font-medium">{m.field_role()}</legend>
					{#each DB_ROLES as value (value)}
						{@const roleGate = gateFor(value)}
						<label
							class="flex items-center gap-2.5 rounded-lg border px-3 py-2 has-checked:border-foreground {roleGate.allowed
								? 'cursor-pointer hover:bg-gray-2'
								: 'cursor-not-allowed opacity-60'}"
							data-tooltip={roleGate.reason}
						>
							<input
								type="radio"
								name="db-login-role"
								{value}
								checked={role === value}
								onchange={() => (role = value)}
								disabled={!roleGate.allowed}
								class="accent-foreground"
							/>
							<span class="font-mono text-[13px]">{value}</span>
							{#if !roleGate.allowed}
								<span class="sr-only">({roleGate.reason})</span>
							{/if}
						</label>
					{/each}
				</fieldset>
				<fieldset class="grid gap-1.5">
					<legend class="mb-1.5 text-sm font-medium">{m.field_duration()}</legend>
					<div class="flex flex-wrap gap-2">
						{#each DURATIONS as option (option.seconds)}
							<label
								class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm hover:bg-gray-2 has-checked:border-foreground"
							>
								<input
									type="radio"
									name="db-login-ttl"
									value={option.seconds}
									checked={ttl === option.seconds}
									onchange={() => (ttl = option.seconds)}
									class="accent-foreground"
								/>
								{option.label()}
							</label>
						{/each}
					</div>
				</fieldset>
				<FormError message={error} />
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button variant="outline" {...props}>{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={pending}>
						{pending ? m.state_working() : m.db_login_create()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
