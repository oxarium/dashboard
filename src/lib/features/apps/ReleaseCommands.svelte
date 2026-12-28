<script lang="ts">
	import Field from '#lib/components/common/Field.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ComposeCheck } from './compose-check.svelte.js';

	/**
	 * What runs once before a new version of a service starts, such as its migrations. The builder has
	 * found it in what the repository tells people to do, so somebody may change it or take it out.
	 */
	let { check }: { check: ComposeCheck } = $props();

	const uid = $props.id();
	/** What the server takes (contract apps.md). */
	const MAX = 500;
</script>

{#each check.commands as { service, command } (service)}
	<Field id="{uid}-{service}" label={m.apps_runs_before({ service })}>
		{#snippet children(props)}
			<Input
				{...props}
				class="font-mono text-[13px]"
				maxlength={MAX}
				autocomplete="off"
				autocapitalize="off"
				spellcheck={false}
				placeholder={m.apps_runs_nothing()}
				bind:value={
					() => check.changed[service] ?? command, (next) => (check.changed[service] = next)
				}
			/>
		{/snippet}
	</Field>
{/each}
