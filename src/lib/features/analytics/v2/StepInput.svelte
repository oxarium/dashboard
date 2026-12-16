<script lang="ts" module>
	import type { V2Step } from './api';
	import { EVENT_NAME } from './api';

	/** A step as edited: an event's name or a page's path (`/blog/*`: a prefix). */
	export type StepDraft = { kind: 'event' | 'page'; value: string };

	export function stepOf(draft: StepDraft): V2Step | null {
		const value = draft.value.trim();
		if (draft.kind === 'event') return EVENT_NAME.test(value) ? { event: value } : null;
		return value.startsWith('/') && value.length <= 200 ? { page: value } : null;
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { INPUT, SELECT } from './ScopeBar.svelte';

	let {
		step = $bindable(),
		label
	}: {
		step: StepDraft;
		/** Names the pair of fields ("Step 2"). */
		label: string;
	} = $props();

	const invalid = $derived(step.value.trim() !== '' && stepOf(step) === null);
</script>

<div class="flex min-w-0 flex-1 items-center gap-2" role="group" aria-label={label}>
	<select class={SELECT} bind:value={step.kind} aria-label={m.av2_step_kind()}>
		<option value="page">{m.av2_step_page()}</option>
		<option value="event">{m.av2_step_event()}</option>
	</select>
	<input
		class="{INPUT} min-w-0 flex-1 font-mono"
		bind:value={step.value}
		placeholder={step.kind === 'page' ? '/pricing' : 'signup'}
		aria-label={step.kind === 'page' ? m.av2_step_path() : m.av2_step_name()}
		aria-invalid={invalid}
		autocomplete="off"
		spellcheck="false"
	/>
</div>
