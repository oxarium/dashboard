<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import PackageIcon from '@lucide/svelte/icons/package';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { billingKeys, productsQuery, setProductActive, type Product } from './api';
	import { KIND, priceLabel } from './labels';
	import ProductDialog from './ProductDialog.svelte';

	/** What customers can buy. `adding` opens the dialog (the page header owns the button). */
	let {
		projectId,
		currency,
		adding = $bindable(false)
	}: { projectId: string; currency: string; adding?: boolean } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const products = createQuery(() => productsQuery(projectId));

	let switching = $state<string>();
	async function setActive(product: Product, active: boolean) {
		switching = product.id;
		try {
			await setProductActive(product.id, active);
			await queryClient.invalidateQueries({ queryKey: billingKeys.products(projectId) });
			toast.success(
				active
					? m.billing_product_on_toast({ name: product.name })
					: m.billing_product_off_toast({ name: product.name })
			);
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			switching = undefined;
		}
	}
</script>

{#if products.isPending}
	<RowsSkeleton rows={3} columns={4} />
{:else if products.isError}
	<QueryError error={products.error} retry={() => products.refetch()} />
{:else if products.data.length === 0}
	<EmptyState
		title={m.billing_products_empty()}
		note={m.billing_products_empty_note()}
		icon={PackageIcon}
	>
		{#snippet action()}
			{#if admin}
				<Button onclick={() => (adding = true)}>{m.billing_product_add()}</Button>
			{/if}
		{/snippet}
	</EmptyState>
{:else}
	<div class="overflow-hidden card">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head class="hidden sm:table-cell">{m.field_type()}</Table.Head>
					<Table.Head class="text-right">{m.billing_product_price()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.billing_product_entitlement()}</Table.Head>
					<Table.Head class="w-20 text-right">{m.billing_product_on_sale()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each products.data as product (product.id)}
					<Table.Row>
						<Table.Cell class={cn('font-medium', !product.active && 'text-gray-11')}>
							{product.name}
						</Table.Cell>
						<Table.Cell class="hidden text-gray-11 sm:table-cell">
							{KIND[product.kind]()}
						</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{priceLabel(product)}</Table.Cell>
						<Table.Cell class="hidden font-mono text-[13px] text-gray-11 md:table-cell">
							{product.entitlement ?? ''}
						</Table.Cell>
						<Table.Cell class="text-right">
							<Switch
								class="align-middle"
								checked={product.active}
								label={m.billing_product_toggle({ name: product.name })}
								disabled={!admin || switching !== undefined}
								onchange={(next) => setActive(product, next)}
							/>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

{#if admin}
	<ProductDialog bind:open={adding} {projectId} {currency} />
{/if}
