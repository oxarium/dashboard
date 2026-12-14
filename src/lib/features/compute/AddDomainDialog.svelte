<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { addDomain, computeKeys, HOSTNAME, type ServiceRuntime } from './api';

	let {
		open = $bindable(false),
		environmentId,
		services
	}: {
		open?: boolean;
		environmentId: string;
		/** Services with a public address: the ones a domain can point at. */
		services: ServiceRuntime[];
	} = $props();

	let hostname = $state('');
	let serviceId = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const service = $derived(services.find((s) => s.service_id === serviceId) ?? services[0]);

	$effect(() => {
		if (open) return;
		hostname = '';
		serviceId = '';
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		// People paste addresses: accept "https://Shop.Example.com/" and keep the name.
		const name = hostname
			.trim()
			.toLowerCase()
			.replace(/^https?:\/\//, '')
			.replace(/[/:].*$/, '');
		const errors: Record<string, string> = {};
		if (!name) errors.hostname = m.field_required();
		else if (!HOSTNAME.test(name)) errors.hostname = m.compute_domain_invalid();
		if (!form.setFields(errors) || !service) return;
		await form.run(async () => {
			const domain = await addDomain(environmentId, name, service.service_id);
			void queryClient.invalidateQueries({ queryKey: computeKeys.domains(environmentId) });
			toast.success(m.compute_domain_added({ hostname: domain.hostname }));
			open = false;
		});
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.compute_domain_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<Field id="domain-hostname" label={m.compute_domain_hostname()} error={form.fields.hostname}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={hostname}
						placeholder="shop.example.com"
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						inputmode="url"
						class="font-mono text-[13px]"
						oninput={() => form.clear('hostname')}
					/>
				{/snippet}
			</Field>
			{#if services.length > 1}
				<div class="grid gap-1.5">
					<Label id="domain-service-label">{m.compute_domain_service()}</Label>
					<Select.Root
						type="single"
						value={service?.service_id ?? ''}
						onValueChange={(value) => (serviceId = value)}
					>
						<Select.Trigger class="w-full" aria-labelledby="domain-service-label">
							<span class="font-mono text-[13px]">{service?.service_name}</span>
						</Select.Trigger>
						<Select.Content>
							{#each services as option (option.service_id)}
								<Select.Item value={option.service_id} label={option.service_name}>
									<span class="font-mono text-[13px]">{option.service_name}</span>
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
			{/if}
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.compute_domain_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
