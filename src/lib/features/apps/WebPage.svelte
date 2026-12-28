<script lang="ts">
	import type { FormController } from '#lib/components/common/form.svelte.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { pageName, type ComposeCheck } from './compose-check.svelte.js';

	/** Which service of a compose file is the web page, where the file leaves that open. */
	let { check, form }: { check: ComposeCheck; form: FormController } = $props();

	const uid = $props.id();
</script>

{#if check.offered.length > 0}
	<div class="grid gap-1.5">
		<Choice
			name="{uid}-web"
			legend={m.apps_web_question()}
			options={check.offered.map((one) => ({ value: pageName(one), label: pageName(one) }))}
			bind:value={
				() => check.page,
				(value) => {
					check.page = value;
					form.clear('web');
				}
			}
		/>
		{#if form.fields.web}
			<p class="text-sm text-danger-text" role="alert">{form.fields.web}</p>
		{/if}
	</div>
{/if}
