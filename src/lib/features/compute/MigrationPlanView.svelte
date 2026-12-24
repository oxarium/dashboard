<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { MigrationPlan } from './api';

	/**
	 * What a deployment does to its database: the pending files with their destructive findings
	 * (these need an approval) and lock hazards (warnings with the online form to use), and which
	 * files wait until the new version serves (`after_switch`, compute.md "Expand before, contract
	 * after the switch") with how that run went.
	 */
	let { plan }: { plan: MigrationPlan } = $props();

	type WarningKind = MigrationPlan['pending'][number]['warnings'][number]['kind'];
	const HAZARD: Record<WarningKind, () => string> = {
		index_without_concurrently: m.migration_hazard_index_without_concurrently,
		constraint_without_not_valid: m.migration_hazard_constraint_without_not_valid,
		set_not_null: m.migration_hazard_set_not_null,
		volatile_default: m.migration_hazard_volatile_default,
		table_rewrite: m.migration_hazard_table_rewrite,
		lock_table: m.migration_hazard_lock_table
	};

	const later = $derived(new Set(plan.after_switch ?? []));
	const state = $derived(plan.after_switch_state ?? null);
</script>

<section aria-labelledby="deployment-migrations" class="grid gap-2">
	<h3 id="deployment-migrations" class="flex items-center gap-2 text-sm font-medium">
		{m.compute_deploy_migrations()}
		<span class="text-[13px] font-normal text-gray-11">
			{plan.pending.length === 0
				? m.compute_deploy_migrations_none()
				: m.compute_deploy_migrations_pending({ count: plan.pending.length })}
		</span>
	</h3>

	{#if later.size > 0}
		{#if state === 'failed'}
			<div class="grid gap-1.5 text-[13px]" role="alert">
				<p class="font-medium text-danger-text">{m.migration_after_switch_failed()}</p>
				{#if plan.after_switch_error}
					<code class="font-mono text-[12px] break-words">{plan.after_switch_error}</code>
				{/if}
				<p class="text-gray-11">{m.migration_after_switch_failed_note()}</p>
			</div>
		{:else}
			<p class="text-[13px] text-gray-11">
				{state === 'done'
					? m.migration_after_switch_done({ count: later.size })
					: state === 'pending'
						? m.migration_after_switch_running({ count: later.size })
						: m.migration_after_switch_planned({ count: later.size })}
			</p>
		{/if}
	{/if}

	{#if plan.pending.length > 0}
		<ul class="rows">
			{#each plan.pending as file (file.name)}
				<li class="row flex-col items-stretch gap-1.5 py-2.5 text-[13px]">
					<div class="flex flex-wrap items-baseline gap-x-3">
						<span class="truncate font-mono">{file.name}</span>
						{#if later.has(file.name)}
							<span class="text-gray-11">{m.migration_after_switch_badge()}</span>
						{/if}
						{#if file.destructive}
							<span class="font-medium text-danger-text">{m.compute_deploy_destructive()}</span>
						{/if}
					</div>
					{#each file.findings as finding, i (i)}
						<code class="font-mono text-[12px] break-words">
							<span class="text-gray-11">{finding.line}:</span>
							{finding.statement}
						</code>
					{/each}
					{#each file.warnings ?? [] as warning, i (i)}
						<div class="relative grid gap-1 [--hang:-0.875rem]">
							<span class="hang top-2.5! dot text-amber" aria-hidden="true"></span>
							<p>
								{m.migration_hazard_line({ line: warning.line })}
								{HAZARD[warning.kind]()}
							</p>
							<code class="font-mono text-[12px] break-words">{warning.statement}</code>
							<p class="text-gray-11">
								{m.migration_hazard_instead()}
								<code class="font-mono text-[12px] break-words text-foreground">
									{warning.suggestion}
								</code>
							</p>
						</div>
					{/each}
				</li>
			{/each}
		</ul>
		{#if plan.pending.some((file) => (file.warnings ?? []).length > 0)}
			<p class="text-[13px] text-gray-11">{m.migration_hazard_note()}</p>
		{/if}
	{/if}
</section>
