<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import AnswerField from '#lib/features/apps/AnswerField.svelte';
	import { appQuery } from '#lib/features/apps/api.js';
	import { answers, questionsIn } from '#lib/features/apps/model.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import PreviewsChoice from './PreviewsChoice.svelte';
	import { changeAddon, refreshAddons, type Addon } from './api';

	/** The answers it runs with, and what a preview gets. Only another answer restarts it. */
	let { addon, busy }: { addon: Addon; busy: boolean } = $props();

	let values = $state<Record<string, string>>({});
	let previews = $state<Addon['previews'] | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// The catalogue knows the questions in the reader's language; without it they are in English.
	const app = createQuery(() => appQuery(addon.slug));
	const questions = $derived(questionsIn(addon.questions, app.data?.translations, getLocale()));
	const changed = $derived(answers(addon.questions, values));
	const restarts = $derived(Object.keys(changed).length > 0);
	const other = $derived(previews !== null && previews !== addon.previews ? previews : undefined);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		await form.run(async () => {
			await changeAddon(addon.id, {
				...(restarts ? { values: changed } : {}),
				...(other ? { previews: other } : {})
			});
			await refreshAddons(addon.environment_id);
			values = {};
			previews = null;
		});
	}
</script>

<Card title={m.nav_settings()}>
	<form
		bind:this={formEl}
		onsubmit={submit}
		novalidate
		class="grid gap-5"
		data-testid="addon-settings"
	>
		<FormError message={form.error} calm={form.calm} />
		{#each questions as one (one.name)}
			<AnswerField
				question={one}
				{form}
				empty={one.default ?? undefined}
				bind:value={() => values[one.name], (value) => (values[one.name] = value ?? '')}
			/>
		{/each}
		<PreviewsChoice bind:value={() => previews ?? addon.previews, (value) => (previews = value)} />
		<div>
			<Button
				type="submit"
				variant="outline"
				disabled={form.pending || (!restarts && !other) || (restarts && busy)}
			>
				{form.pending ? m.state_working() : restarts ? m.addon_save_restart() : m.action_save()}
			</Button>
		</div>
	</form>
</Card>
