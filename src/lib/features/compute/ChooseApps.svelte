<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { Choice } from './choice.svelte.js';

	/** Where a repository holds several apps: which of them run. */
	let { choice, class: className = '' }: { choice: Choice; class?: string } = $props();
</script>

<div class={className}>
	<fieldset data-testid="choose-apps">
		<legend class="mb-1.5 text-sm font-medium">{m.choice_title()}</legend>
		{#each choice.apps as app (app.name)}
			<label
				class="flex cursor-pointer items-center gap-3 border-t border-line py-2.5 first-of-type:border-t-0"
			>
				<Checkbox
					checked={choice.picked.includes(app.name)}
					onCheckedChange={(on) => choice.pick(app.name, on)}
				/>
				<span class="grid min-w-0 flex-1 leading-tight">
					<span class="flex items-center gap-2">
						<span class="truncate font-mono text-[13px] font-medium">{app.name}</span>
						<span class="text-[13px] text-gray-11">
							{app.kind === 'worker' ? m.compute_kind_worker() : app.framework}
						</span>
					</span>
					<span class="truncate font-mono text-[12.5px] text-gray-11">{app.root}</span>
				</span>
			</label>
		{/each}
	</fieldset>
</div>
