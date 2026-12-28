<script lang="ts">
	import type { ComposeFinding } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import { projectNamesQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';
	import { tick } from 'svelte';
	import AppAnswers from './AppAnswers.svelte';
	import AppPlan from './AppPlan.svelte';
	import ComposeEditor from './ComposeEditor.svelte';
	import Findings from './Findings.svelte';
	import WebPage from './WebPage.svelte';
	import { installApp, updateApp, type AppSettings, type AppTranslations } from './api';
	import { ComposeCheck } from './compose-check.svelte.js';
	import { openInstalled, openUpdated } from './install';
	import { freeName, inTheWay, isSettingsFile, nameOf, questionsIn, readSettings } from './model';

	/**
	 * Somebody's own docker-compose.yml: pasted, dropped or chosen, looked at while it is written,
	 * and installed as it is. The same page changes an app that came from such a file (`project`),
	 * and starts from an app of the catalogue (`compose` and `settings` filled in).
	 */
	let {
		initial = { compose: '', settings: null },
		title,
		back,
		project,
		withoutBackup = false
	}: {
		initial?: { compose: string; settings: AppSettings | null; name?: string };
		title: string;
		back: { href: ResolvedPathname; label: string };
		/** The project whose file this is. */
		project?: { id: string; name: string };
		/** Its disks could not be backed up, and somebody goes on without. */
		withoutBackup?: boolean;
	} = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace!);

	type File_ = 'compose' | 'settings';
	const FILES: { value: File_; label: string }[] = [
		{ value: 'compose', label: 'docker-compose.yml' },
		{ value: 'settings', label: 'oxarium.json' }
	];
	const EXAMPLE: Record<File_, string> = {
		compose: 'services:\n  web:\n    image: nginx:1.29\n    ports:\n      - "80:80"',
		settings: '{\n  "web": [{ "service": "web", "port": 80 }]\n}'
	};
	let shown = $state<File_>('compose');
	// Filled in once, when the page opens; from then on they belong to whoever types.
	// svelte-ignore state_referenced_locally
	let compose = $state(initial.compose);
	// svelte-ignore state_referenced_locally
	let settingsText = $state(
		initial.settings ? `${JSON.stringify(initial.settings, null, 2)}\n` : ''
	);
	let file = $state<string | null>(null);
	let typed = $state<string | null>(null);

	const settings = $derived(readSettings(settingsText));
	const source = $derived(
		compose.trim() && settings.ok
			? { compose, ...(settings.settings ? { settings: settings.settings } : {}) }
			: null
	);
	const check = new ComposeCheck(
		() => ws.id,
		() => source,
		() => project?.id
	);
	const answer = $derived(check.answer);
	/** The server's answer has the labels in English; the settings may know them in other languages. */
	const questions = $derived(
		questionsIn(
			answer?.questions ?? [],
			settings.ok ? (settings.settings?.translations as AppTranslations | undefined) : undefined,
			getLocale()
		)
	);

	/** What the last press of the button was refused for, until the text changes. */
	let refused = $state.raw<{ text: string; findings: readonly ComposeFinding[] } | null>(null);
	const errors = $derived(
		refused && refused.text === compose + settingsText ? inTheWay(refused.findings) : check.errors
	);
	const { notes } = $derived(check);

	const projects = createQuery(() => ({ ...projectNamesQuery(ws.id), enabled: !project }));
	const taken = $derived(projects.data ? [...projects.data.values()] : []);
	const proposed = $derived.by(() => {
		const said = settings.ok ? settings.settings?.name : undefined;
		const base =
			typeof said === 'string' && said ? said : nameOf(compose, file) || (initial.name ?? '');
		return base ? freeName(base, taken) : '';
	});
	const name = $derived(typed ?? proposed);

	let editor = $state<ComposeEditor | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	/** To a line of the compose file, also from the other file. */
	async function go(line: number) {
		shown = 'compose';
		await tick();
		editor?.show(line);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!settings.ok) {
			shown = 'settings';
			return;
		}
		// The first thing in the way is where the caret goes; without a file, its first line.
		const first = errors.find((one) => one.line)?.line;
		if (first || !source) return void go(first ?? 1);
		const missing = check.missing(questions);
		if (!project && !name.trim()) missing.name = m.field_required();
		if (!form.setFields(missing)) return;
		const sent = {
			compose,
			...(check.settings ? { settings: check.settings } : {}),
			values: check.given
		};
		const text = compose + settingsText;
		await form.run(
			async () => {
				if (project) {
					await updateApp(project.id, {
						...sent,
						...(withoutBackup ? { without_backup: true } : {})
					});
					await openUpdated(ws, project.id);
				} else {
					await openInstalled(
						ws,
						await installApp(ws.id, { ...sent, managed: { ...check.managed }, name: name.trim() })
					);
				}
			},
			{
				onError: (error) => {
					if (error.findings.length > 0) refused = { text, findings: error.findings };
					if (error.code !== 'name_taken') return false;
					form.fields = { name: error.message };
					return true;
				}
			}
		);
	}

	// Files: chosen or dropped, one or both at once; each finds its own place.
	let picker = $state<HTMLInputElement | null>(null);
	let over = $state(false);
	async function take(files: FileList | null | undefined) {
		for (const one of files ?? []) {
			if (one.size > 262_144) {
				form.error = m.apps_file_too_large();
				continue;
			}
			const text = await one.text();
			const kind = isSettingsFile(one.name, text) ? 'settings' : 'compose';
			if (kind === 'settings') settingsText = text;
			else {
				compose = text;
				file = one.name;
			}
			shown = kind;
		}
	}
	const uid = $props.id();
</script>

<PageHeader {title} {back}>
	{#snippet actions()}
		<Button type="submit" form="app-install" disabled={form.pending}>
			{form.pending ? m.state_working() : project ? m.apps_apply() : m.apps_install()}
		</Button>
	{/snippet}
</PageHeader>

<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
	<!-- svelte-ignore a11y_no_static_element_interactions (a file can be dropped; the button beside the title does the same) -->
	<div
		class={['min-w-0 rounded-lg', over && 'ring-2 ring-ring']}
		ondragover={(event) => {
			event.preventDefault();
			over = true;
		}}
		ondragleave={() => (over = false)}
		ondrop={(event) => {
			event.preventDefault();
			over = false;
			void take(event.dataTransfer?.files);
		}}
	>
		<Card title={m.apps_file()} flush class="overflow-hidden">
			{#snippet actions()}
				<input
					bind:this={picker}
					type="file"
					multiple
					accept=".yml,.yaml,.json,application/yaml,application/json"
					class="hidden"
					aria-hidden="true"
					tabindex="-1"
					onchange={(event) => {
						void take(event.currentTarget.files);
						event.currentTarget.value = '';
					}}
				/>
				<Button size="sm" variant="outline" onclick={() => picker?.click()}>
					{m.apps_choose_file()}
				</Button>
			{/snippet}
			{#snippet toolbar()}
				<Choice
					name="{uid}-file"
					legend={m.apps_file()}
					hideLegend
					options={FILES}
					bind:value={shown}
				/>
			{/snippet}
			{#if shown === 'compose'}
				<ComposeEditor
					bind:this={editor}
					bind:value={compose}
					label="docker-compose.yml"
					describedby={errors.length > 0 ? `${uid}-errors` : undefined}
					marked={errors.flatMap((one) => (one.line ? [one.line] : []))}
					placeholder={EXAMPLE.compose}
				/>
			{:else}
				<ComposeEditor
					bind:value={settingsText}
					label="oxarium.json"
					marked={!settings.ok && settings.line ? [settings.line] : []}
					placeholder={EXAMPLE.settings}
				/>
			{/if}
			<div aria-live="polite">
				{#if !settings.ok}
					<p class="border-t border-line px-5 py-3 text-sm text-danger-text">
						{m.apps_settings_invalid()}
					</p>
				{:else if check.error && check.unreadable.length === 0}
					<div class="border-t border-line px-5 py-4">
						<QueryError error={check.error} retry={() => check.refetch()} />
					</div>
				{/if}
			</div>
		</Card>
	</div>

	<div class="grid min-w-0 gap-6">
		<!-- Beside the file, not under it: the file can be long, and this is what to do next. -->
		<div aria-live="polite" class="contents">
			{#if errors.length > 0}
				<Card title={m.apps_fix_first()} flush>
					<div id="{uid}-errors"><Findings findings={errors} tone="error" online={go} /></div>
				</Card>
			{/if}
		</div>
		<form id="app-install" bind:this={formEl} onsubmit={submit} novalidate class="contents">
			<!-- A file that is changed has often nothing left to ask. -->
			{#if !project || check.asks}
				<Card title={m.nav_settings()}>
					<div class="grid gap-5">
						<AppAnswers
							bind:name={() => name, (value) => (typed = value)}
							bind:values={check.values}
							bind:managed={check.managed}
							{questions}
							check={answer}
							named={!project}
							own
							{form}
						/>
						<WebPage {check} {form} />
					</div>
				</Card>
			{:else}
				<FormError message={form.error} calm={form.calm} />
			{/if}
			<button type="submit" class="sr-only" tabindex="-1" aria-hidden="true"></button>
		</form>
		{#if answer && !check.error && answer.services.length + answer.databases.length > 0}
			<Card title={project ? m.apps_becomes() : m.apps_creates()}>
				<AppPlan check={answer} pending={check.pending} />
			</Card>
		{/if}
		{#if notes.length > 0}
			<Card title={m.apps_differs()} flush>
				<Findings findings={notes} tone="note" online={go} />
			</Card>
		{/if}
	</div>
</div>
