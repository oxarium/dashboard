<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { onDestroy } from 'svelte';
	import RenameKeysDialog from './RenameKeysDialog.svelte';
	import { revealVariables, type Addon } from './api';
	import { isHidden } from './model';

	/**
	 * What the project gets from an add-on: each variable with its value, a password hidden, and the
	 * project's own names for parts of the address (`REDIS_HOST`) behind them. The values come only from the reveal call (admin+, audited), stay in this component, and are
	 * dropped again after a minute or when the page is left.
	 */
	let { addon, may, admin }: { addon: Addon; may: boolean; admin: boolean } = $props();

	const HIDE_AFTER_MS = 60_000;
	let values = $state.raw<ReadonlyMap<string, string> | null>(null);
	let shown = $state<Record<string, boolean>>({});
	let busy = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function forget() {
		clearTimeout(timer);
		values = null;
		shown = {};
	}
	onDestroy(forget);

	async function valueOf(key: string): Promise<string | undefined> {
		if (values) return values.get(key);
		busy = true;
		try {
			values = await revealVariables(addon.id);
			clearTimeout(timer);
			timer = setTimeout(forget, HIDE_AFTER_MS);
			return values.get(key);
		} catch (error) {
			toastFailure(error);
			return undefined;
		} finally {
			busy = false;
		}
	}
	async function toggle(key: string) {
		if (shown[key]) shown[key] = false;
		else if ((await valueOf(key)) !== undefined) shown[key] = true;
	}

	let copied = $state<string | null>(null);
	async function copy(key: string) {
		const value = await valueOf(key);
		if (value === undefined) return;
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			// The browser refused the clipboard: show it to copy by hand.
			shown[key] = true;
			return;
		}
		copied = key;
		setTimeout(() => (copied = null), 2000);
	}

	let renaming = $state(false);
</script>

<Card title={m.nav_variables()} flush>
	{#snippet actions()}
		{#if may}
			<Button size="sm" variant="outline" onclick={() => (renaming = true)}>
				{m.addon_rename()}
			</Button>
		{/if}
	{/snippet}
	<dl class="rows" data-testid="addon-variables">
		{#each [...addon.variables, ...addon.names] as one (one.key)}
			{@const open = shown[one.key] ? values?.get(one.key) : undefined}
			<div class="row min-h-11 flex-wrap gap-x-4 gap-y-0 py-1.5 text-[13px]">
				<dt class="w-full truncate font-mono font-medium sm:w-44 sm:shrink-0">{one.key}</dt>
				<dd class="flex min-w-0 flex-1 items-center gap-1">
					<span
						class={['min-w-0 font-mono', open ? 'wrap-anywhere' : 'truncate text-gray-11']}
						data-testid="addon-value"
					>
						{open ?? one.text}
					</span>
					{#if !isHidden(one.text)}
						<CopyButton
							value={one.text}
							label={m.db_copy_named({ name: one.key })}
							variant="ghost"
							size="icon-sm"
						/>
					{:else if admin}
						<Button
							variant="ghost"
							size="icon-sm"
							disabled={busy}
							aria-label="{open ? m.password_hide() : m.password_show()}: {one.key}"
							aria-pressed={open !== undefined}
							onclick={() => toggle(one.key)}
						>
							{#if open}<EyeOffIcon aria-hidden="true" />{:else}<EyeIcon aria-hidden="true" />{/if}
						</Button>
						<Button
							variant="ghost"
							size="icon-sm"
							disabled={busy}
							aria-label={m.db_copy_named({ name: one.key })}
							onclick={() => copy(one.key)}
						>
							{#if copied === one.key}
								<CheckIcon aria-hidden="true" />
							{:else}
								<CopyIcon aria-hidden="true" />
							{/if}
						</Button>
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
</Card>

{#if may}<RenameKeysDialog bind:open={renaming} {addon} />{/if}
