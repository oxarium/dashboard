<script lang="ts">
	import { describeError, type ApiError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { bytes, cores } from '#lib/features/fleet/units.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { tierLabel } from '#lib/features/databases/status.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { computeKeys, setServiceTier, updateRuntime, type ServiceRuntime } from './api';
	import { idleDuration } from './status';

	/** How much of one service an environment runs: instances, size, sleep. */
	let { open = $bindable(false), runtime }: { open?: boolean; runtime: ServiceRuntime | null } =
		$props();

	const MIB = 1024 * 1024;
	const MEMORY = [256, 512, 1024, 2048, 4096].map((mib) => mib * MIB);
	const CPU = [250, 500, 1000, 2000];
	const SLEEP = [300, 900, 3600];

	let replicas = $state(1);
	let memory = $state(MEMORY[0]);
	let cpu = $state(CPU[0]);
	/** Seconds as text for the select; "never" = null. */
	let sleep = $state('never');
	let isPublic = $state(true);
	let formEl = $state<HTMLFormElement | null>(null);
	// With the element it finds the fields it marks invalid instead of repeating them on top.
	const form = new FormController(() => formEl);

	$effect(() => {
		if (!open || !runtime) return;
		replicas = runtime.replicas;
		memory = runtime.resources.memory_bytes;
		cpu = runtime.resources.cpu_millis;
		sleep = runtime.sleep_after_s === null ? 'never' : String(runtime.sleep_after_s);
		isPublic = runtime.public;
		form.error = undefined;
		form.fields = {};
	});

	const memoryOptions = $derived([...new Set([...MEMORY, memory])].sort((a, b) => a - b));
	const cpuOptions = $derived([...new Set([...CPU, cpu])].sort((a, b) => a - b));
	const sleepOptions = $derived(
		[...new Set([...SLEEP, ...(sleep === 'never' ? [] : [Number(sleep)])])].sort((a, b) => a - b)
	);
	/** The free tier runs one instance and always sleeps when idle (compute.md, tiers). */
	const free = $derived(runtime?.tier === 'free');
	const sleeps = $derived(runtime?.kind === 'web' || runtime?.kind === 'api');
	const sleepLabel = (value: string) =>
		value === 'never' ? m.compute_scale_sleep_never() : idleDuration(Number(value));

	/** `tier_limit_exceeded`: say the most the tier allows, in the unit of the control. */
	function tierLimits(error: ApiError): boolean {
		const entries = Object.entries(error.limits);
		if (entries.length === 0) return false;
		const unit: Record<string, (limit: number) => string> = {
			'resources.memory_bytes': bytes,
			'resources.cpu_millis': cores
		};
		form.fields = {
			...error.fields,
			...Object.fromEntries(
				entries.map(([field, limit]) => [
					field,
					limit === null
						? m.compute_scale_tier_limit()
						: m.compute_scale_tier_max({ limit: (unit[field] ?? String)(limit) })
				])
			)
		};
		return true;
	}

	const shell = useShell();
	let tierPending = $state(false);
	async function changeTier() {
		const target = runtime;
		if (!target) return;
		const next = target.tier === 'free' ? 'paid' : 'free';
		tierPending = true;
		form.error = undefined;
		try {
			await setServiceTier(target.environment_id, target.service_id, next);
			await queryClient.invalidateQueries({ queryKey: computeKeys.all(target.environment_id) });
			toast.success(m.compute_tier_changed({ name: target.service_name, tier: tierLabel(next) }));
			open = false;
		} catch (error) {
			form.error = describeError(error);
		} finally {
			tierPending = false;
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const target = runtime;
		if (!target) return;
		await form.run(
			async () => {
				const { held } = await updateRuntime(target.environment_id, target.service_id, {
					replicas,
					resources: { cpu_millis: cpu, memory_bytes: memory },
					...(sleeps ? { sleep_after_s: sleep === 'never' ? null : Number(sleep) } : {}),
					...(target.kind === 'api' ? { public: isPublic } : {})
				});
				void queryClient.invalidateQueries({
					queryKey: computeKeys.all(target.environment_id)
				});
				if (held) toast.info(m.compute_scale_held());
				else toast.success(m.compute_scale_saved({ name: target.service_name }));
				open = false;
			},
			{ onError: tierLimits }
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		{#if runtime}
			<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
				<Dialog.Header>
					<Dialog.Title>{m.compute_scale_title({ name: runtime.service_name })}</Dialog.Title>
				</Dialog.Header>
				<FormError message={form.error} calm={form.calm} />
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-line py-3">
					<p class="min-w-0 flex-1 text-[13px]">
						<span class="font-medium">{m.compute_tier()}: {tierLabel(runtime.tier)}</span>
						<span class="block text-gray-11">
							{free ? m.compute_tier_free_note() : m.compute_tier_paid_note()}
						</span>
						{#if !shell.operator}
							<span class="block text-gray-11">{m.compute_tier_operator()}</span>
						{/if}
					</p>
					{#if shell.operator}
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={tierPending}
							onclick={changeTier}
						>
							{tierPending
								? m.state_working()
								: free
									? m.compute_tier_to_paid()
									: m.compute_tier_to_free()}
						</Button>
					{/if}
				</div>
				<div class="grid grid-cols-2 gap-4">
					{#if runtime.kind !== 'cron'}
						<div class="col-span-2 grid gap-1.5">
							<Label for="scale-replicas">{m.compute_scale_instances()}</Label>
							<Input
								id="scale-replicas"
								type="number"
								min={0}
								max={free ? 1 : 10}
								inputmode="numeric"
								class="w-24"
								bind:value={replicas}
								aria-invalid={form.fields.replicas ? true : undefined}
								aria-describedby={form.fields.replicas ? 'scale-replicas-error' : undefined}
							/>
							{#if form.fields.replicas}
								<p id="scale-replicas-error" class="text-sm text-danger-text">
									{form.fields.replicas}
								</p>
							{/if}
						</div>
					{/if}
					<div class="grid gap-1.5">
						<Label id="scale-memory-label">{m.compute_memory()}</Label>
						<Select.Root
							type="single"
							value={String(memory)}
							onValueChange={(value) => (memory = Number(value))}
						>
							<Select.Trigger
								class="w-full"
								aria-labelledby="scale-memory-label"
								aria-invalid={form.fields['resources.memory_bytes'] ? true : undefined}
								aria-describedby={form.fields['resources.memory_bytes']
									? 'scale-memory-error'
									: undefined}
							>
								{bytes(memory)}
							</Select.Trigger>
							<Select.Content>
								{#each memoryOptions as option (option)}
									<Select.Item value={String(option)} label={bytes(option)}>
										{bytes(option)}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
						{#if form.fields['resources.memory_bytes']}
							<p id="scale-memory-error" class="text-sm text-danger-text">
								{form.fields['resources.memory_bytes']}
							</p>
						{/if}
					</div>
					<div class="grid gap-1.5">
						<Label id="scale-cpu-label">{m.compute_scale_cpu()}</Label>
						<Select.Root
							type="single"
							value={String(cpu)}
							onValueChange={(value) => (cpu = Number(value))}
						>
							<Select.Trigger
								class="w-full"
								aria-labelledby="scale-cpu-label"
								aria-invalid={form.fields['resources.cpu_millis'] ? true : undefined}
								aria-describedby={form.fields['resources.cpu_millis']
									? 'scale-cpu-error'
									: undefined}
							>
								{cores(cpu)}
							</Select.Trigger>
							<Select.Content>
								{#each cpuOptions as option (option)}
									<Select.Item value={String(option)} label={cores(option)}>
										{cores(option)}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
						{#if form.fields['resources.cpu_millis']}
							<p id="scale-cpu-error" class="text-sm text-danger-text">
								{form.fields['resources.cpu_millis']}
							</p>
						{/if}
					</div>
					{#if sleeps}
						<div class="col-span-2 grid gap-1.5">
							<Label id="scale-sleep-label">{m.compute_scale_sleep()}</Label>
							<Select.Root type="single" value={sleep} onValueChange={(value) => (sleep = value)}>
								<Select.Trigger
									class="w-full"
									aria-labelledby="scale-sleep-label"
									aria-invalid={form.fields.sleep_after_s ? true : undefined}
									aria-describedby={form.fields.sleep_after_s ? 'scale-sleep-error' : undefined}
								>
									{sleepLabel(sleep)}
								</Select.Trigger>
								<Select.Content>
									{#each sleepOptions as option (option)}
										<Select.Item value={String(option)} label={sleepLabel(String(option))}>
											{sleepLabel(String(option))}
										</Select.Item>
									{/each}
									<Select.Item value="never" label={m.compute_scale_sleep_never()} disabled={free}>
										{m.compute_scale_sleep_never()}
										{#if free}
											<span class="ml-auto pl-3 text-xs text-gray-11">
												{m.compute_scale_tier_limit()}
											</span>
										{/if}
									</Select.Item>
								</Select.Content>
							</Select.Root>
							{#if form.fields.sleep_after_s}
								<p id="scale-sleep-error" class="text-sm text-danger-text">
									{form.fields.sleep_after_s}
								</p>
							{/if}
						</div>
					{/if}
					{#if runtime.kind === 'api'}
						<label class="col-span-2 flex items-center gap-2.5 text-sm">
							<Checkbox bind:checked={isPublic} />
							{m.compute_scale_public()}
						</label>
					{/if}
				</div>
				<Dialog.Footer>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
