<script lang="ts">
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { hasCode } from '#lib/api/errors.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';

	/**
	 * A new password for one login, asking one thing: has the old one leaked? No (chosen): the app
	 * restarts by itself with the new one and the old one works until then. Yes: the old one and
	 * its connections end now (`immediately`). While an earlier change still runs the server answers
	 * `409 rotation_in_progress`, and only the leaked way goes through: the dialog says so.
	 */
	let {
		open = $bindable(false),
		title,
		onrotate
	}: {
		open?: boolean;
		title: string;
		/** Rotates; `immediately` when the password has leaked. */
		onrotate: (immediately: boolean) => Promise<void>;
	} = $props();

	const CHOICES = [
		{ leaked: false, title: m.db_rotate_not_leaked, body: m.db_rotate_not_leaked_body },
		{ leaked: true, title: m.db_rotate_leaked, body: m.db_rotate_leaked_body }
	];
	let leaked = $state(false);
	let inProgress = $state(false);
	$effect(() => {
		if (!open) return;
		leaked = false;
		inProgress = false;
	});

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const immediately = leaked;
		await form.run(
			async () => {
				await onrotate(immediately);
				open = false;
			},
			{
				onError: (error) => {
					if (immediately || !hasCode(error, 'rotation_in_progress')) return false;
					inProgress = true;
					formEl?.querySelector<HTMLInputElement>('input[value="leaked"]')?.focus();
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<form bind:this={formEl} class="grid gap-4" onsubmit={submit} novalidate>
			<Dialog.Header>
				<Dialog.Title>{title}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<fieldset
				class="grid gap-2"
				aria-describedby={inProgress ? 'rotate-in-progress' : undefined}
				data-testid="db-rotate-question"
			>
				<legend class="mb-2 text-sm font-medium">{m.db_rotate_question()}</legend>
				{#each CHOICES as option (option.leaked)}
					<label
						class={cn(
							'grid cursor-pointer gap-0.5 rounded-lg border px-3.5 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
							leaked === option.leaked
								? 'border-accent-line bg-accent-subtle'
								: 'border-line bg-card hover:bg-gray-2'
						)}
					>
						<input
							type="radio"
							name="db-rotate-leaked"
							value={option.leaked ? 'leaked' : 'not-leaked'}
							checked={leaked === option.leaked}
							class="sr-only"
							onchange={() => (leaked = option.leaked)}
						/>
						<!-- The check, not the tint alone, says which is chosen (forced colours drop the tint). -->
						<span
							class={cn(
								'flex items-center justify-between gap-2 text-sm font-medium',
								leaked === option.leaked && 'text-accent-text'
							)}
						>
							{option.title()}
							<CheckIcon
								class={cn('size-4 shrink-0', leaked !== option.leaked && 'invisible')}
								aria-hidden="true"
							/>
						</span>
						<span class="text-sm text-gray-11">{option.body()}</span>
					</label>
				{/each}
				{#if inProgress && !leaked}
					<p id="rotate-in-progress" class="text-[13px] text-warning-text" role="alert">
						{m.db_rotate_in_progress()}
					</p>
				{/if}
			</fieldset>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button
					type="submit"
					variant={leaked ? 'destructive' : 'default'}
					disabled={form.pending}
					data-testid="db-rotate-confirm"
				>
					{form.pending ? m.state_working() : leaked ? m.db_rotate_now() : m.db_rotate()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
