<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { updateProjectAuth, type ProjectApiAuth, type ProjectAuth } from './api';

	/**
	 * Passkeys in the app itself (`signInWithPasskey`). Each is bound to a domain of the project:
	 * under another one it opens nothing, until the first comes back.
	 */
	let {
		projectId,
		passkeys,
		mayEdit,
		onsaved
	}: {
		projectId: string;
		passkeys: NonNullable<ProjectApiAuth['passkeys']>;
		mayEdit: boolean;
		onsaved: (next: ProjectAuth) => void;
	} = $props();

	// A domain that was taken away stays the chosen one: its passkeys are bound to it.
	const domains = $derived([
		...new Set([...(passkeys.rp_id ? [passkeys.rp_id] : []), ...passkeys.rp_ids])
	]);
	const domain = $derived(passkeys.rp_id ?? passkeys.rp_ids[0]);

	let busy = $state(false);
	let next = $state('');
	let moveOpen = $state(false);

	async function save(change: { enabled?: boolean; rp_id?: string }) {
		const saved = await updateProjectAuth(projectId, { api_auth: { passkeys: change } });
		onsaved(saved);
		const stopped = saved.api_auth.passkeys?.stopped ?? 0;
		if (stopped > 0) toast.warning(m.passkeys_stopped({ count: formatNumber(stopped) }));
		else toast.success(m.enduser_saved());
	}
	async function now(change: { enabled?: boolean; rp_id?: string }) {
		busy = true;
		try {
			await save(change);
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	function choose(value: string) {
		if (value === passkeys.rp_id) return;
		if (!passkeys.rp_id) return void now({ rp_id: value });
		next = value;
		moveOpen = true;
	}
</script>

<Card title={m.passkeys_card()} flush>
	<ul class="rows">
		<li class="row gap-3">
			<span id="passkeys-on" class="flex-1">{m.passkeys_on()}</span>
			<span class={passkeys.enabled ? 'text-success-text' : 'text-gray-11'}>
				{passkeys.enabled ? m.state_on() : m.state_off()}
			</span>
			<Switch
				checked={passkeys.enabled}
				labelledby="passkeys-on"
				disabled={!mayEdit || busy || !domain}
				onchange={(enabled) =>
					now(enabled && !passkeys.rp_id && domain ? { enabled, rp_id: domain } : { enabled })}
			/>
		</li>
		<li class="row gap-3">
			{#if domain}
				<span id="passkeys-domain" class="flex-1">{m.passkeys_domain()}</span>
				{#if mayEdit && domains.length > 1}
					<Select.Root type="single" value={domain} disabled={busy} onValueChange={choose}>
						<Select.Trigger
							size="sm"
							class="max-w-64 font-mono text-[12.5px]"
							aria-labelledby="passkeys-domain"
						>
							<span class="truncate">{domain}</span>
						</Select.Trigger>
						<Select.Content>
							{#each domains as name (name)}
								<Select.Item value={name} label={name}>
									<span class="font-mono text-[12.5px]">{name}</span>
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				{:else}
					<span class="min-w-0 truncate font-mono text-[13px]">{domain}</span>
				{/if}
			{:else}
				<span class="text-gray-11">{m.passkeys_needs_domain()}</span>
			{/if}
		</li>
	</ul>
</Card>

<ConfirmDialog
	bind:open={moveOpen}
	title={m.passkeys_move_title({ domain: next })}
	description={m.passkeys_move_body({ domain: passkeys.rp_id ?? '' })}
	confirmLabel={m.passkeys_move()}
	onConfirm={() => save({ rp_id: next })}
/>
