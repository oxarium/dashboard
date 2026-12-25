<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		billingKeys,
		billingSettingsQuery,
		deleteProduct,
		productsQuery,
		updateProduct,
		type Product
	} from './api';
	import { KIND, priceLabel } from './labels';
	import ProductDialog from './ProductDialog.svelte';

	/** What customers can buy. `adding` opens the dialog (the page header owns the button). */
	let {
		projectId,
		currency,
		adding = $bindable(false)
	}: { projectId: string; currency: string; adding?: boolean } = $props();

	const shell = useShell();
	// A developer while the project has no live payments, an admin after (`locked`).
	const settings = createQuery(() => billingSettingsQuery(projectId));
	const mayEdit = $derived(shell.can(settings.data?.locked ? 'admin' : 'developer'));
	const admin = $derived(shell.can('admin'));

	let editing = $state<Product>();
	let dialogOpen = $state(false);
	$effect(() => {
		if (!adding) return;
		adding = false;
		editing = undefined;
		dialogOpen = true;
	});
	let removing = $state<Product>();
	let removeOpen = $state(false);
	async function remove(product: Product) {
		await deleteProduct(product.id);
		await queryClient.invalidateQueries({ queryKey: billingKeys.products(projectId) });
		toast.success(m.billing_product_deleted({ name: product.name }));
	}
	const products = createQuery(() => productsQuery(projectId));

	let switching = $state<string>();
	async function setActive(product: Product, active: boolean) {
		switching = product.id;
		try {
			await updateProduct(product.id, { active });
			await queryClient.invalidateQueries({ queryKey: billingKeys.products(projectId) });
			toast.success(
				active
					? m.billing_product_on_toast({ name: product.name })
					: m.billing_product_off_toast({ name: product.name })
			);
		} catch (error) {
			toastFailure(error);
		} finally {
			switching = undefined;
		}
	}

	// A table inside a card: its first and last cells keep the card's padding.
</script>

<Card
	title={m.billing_tab_products()}
	count={products.data?.length ? formatNumber(products.data.length) : undefined}
	flush
>
	{#if products.isPending}
		<div class="p-5"><RowsSkeleton rows={3} columns={4} /></div>
	{:else if products.isError}
		<div class="p-5"><QueryError error={products.error} retry={() => products.refetch()} /></div>
	{:else if products.data.length === 0}
		<div class="px-5 py-2">
			<EmptyState
				icon="tag"
				title={m.billing_products_empty()}
				note={m.billing_products_empty_note()}
			>
				{#snippet action()}
					{#if mayEdit}
						<Button onclick={() => (adding = true)}>{m.billing_product_add()}</Button>
					{/if}
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<Table.Root class={IN_CARD}>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head class="hidden sm:table-cell">{m.field_type()}</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">
						{m.billing_product_price()}
					</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.billing_product_entitlement()}</Table.Head>
					<Table.Head class="w-20 text-right">{m.billing_product_on_sale()}</Table.Head>
					{#if mayEdit}
						<Table.Head class="w-20"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each products.data as product (product.id)}
					<Table.Row>
						<!-- On a phone it takes the room that the switch leaves, and the price with it. -->
						<Table.Cell class="max-sm:w-full max-sm:max-w-0">
							<div class="grid leading-tight sm:w-max">
								<span
									class={cn(
										'font-medium max-sm:whitespace-normal',
										!product.active && 'text-gray-11'
									)}
								>
									{product.name}
								</span>
								<span class="truncate font-mono text-[12.5px] text-gray-11">{product.key}</span>
								<span class="pt-0.5 text-sm whitespace-normal sm:hidden">
									{priceLabel(product).replace(' / ', ' /\u00a0')}
								</span>
							</div>
						</Table.Cell>
						<Table.Cell class="hidden text-gray-11 sm:table-cell">
							{KIND[product.kind]()}
						</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums sm:table-cell">
							{priceLabel(product)}
						</Table.Cell>
						<Table.Cell class="hidden font-mono text-[13px] text-gray-11 md:table-cell">
							{product.entitlement ?? ''}
						</Table.Cell>
						<Table.Cell class="text-right">
							<Switch
								class="align-middle"
								checked={product.active}
								label={m.billing_product_toggle({ name: product.name })}
								disabled={!mayEdit || switching !== undefined}
								onchange={(next) => setActive(product, next)}
							/>
						</Table.Cell>
						{#if mayEdit}
							<Table.Cell class="text-right whitespace-nowrap">
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={m.billing_product_edit_named({ name: product.name })}
									onclick={() => {
										editing = product;
										dialogOpen = true;
									}}
								>
									<PencilIcon aria-hidden="true" />
								</Button>
								{#if admin}
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.billing_product_delete_named({ name: product.name })}
										onclick={() => {
											removing = product;
											removeOpen = true;
										}}
									>
										<Trash2Icon aria-hidden="true" />
									</Button>
								{/if}
							</Table.Cell>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</Card>

{#if mayEdit}
	<ProductDialog bind:open={dialogOpen} {projectId} {currency} {editing} />
{/if}
{#if removing}
	{@const product = removing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.billing_product_delete_title({ name: product.name })}
		description={m.billing_product_delete_body()}
		confirmLabel={m.action_delete()}
		onConfirm={() => remove(product)}
	/>
{/if}
