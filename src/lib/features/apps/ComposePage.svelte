<script lang="ts">
	import type { ComposeFinding } from '#lib/api/errors.js';
	import { ApiError, hasCode } from '#lib/api/errors.js';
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
	import {
		checkQuery,
		installApp,
		updateApp,
		type AppCheck,
		type AppSettings,
		type AppSource,
		type AppTranslations
	} from './api';
	import { openInstalled, openUpdated } from './install';
	import {
		answers,
		freeName,
		isSettingsFile,
		nameOf,
		questionsIn,
		readSettings,
		unanswered
	} from './model';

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
	let values = $state<Record<string, string>>({});
	let managed = $state<Record<string, boolean>>({});
	/** "service:port" of the web page, where the file leaves it open. */
	let web = $state('');

	const settings = $derived(readSettings(settingsText));
	const source = $derived.by<AppSource | null>(() => {
		if (!compose.trim() || !settings.ok) return null;
		const [service = '', port] = web.split(':');
		const own = web ? { ...settings.settings, web: [{ service, port: Number(port) }] } : undefined;
		const all = own ?? settings.settings;
		return {
			compose,
			...(all ? { settings: all } : {}),
			values: { ...values },
			managed: { ...managed }
		};
	});

	// Looked at half a second after the last key.
	let asked = $state.raw<AppSource | null>(null);
	let settled = $state(true);
	$effect(() => {
		const next = source;
		settled = false;
		const timer = setTimeout(
			() => {
				asked = next;
				settled = true;
			},
			asked === null ? 0 : 500
		);
		return () => clearTimeout(timer);
	});
	const check = createQuery(() => ({
		...checkQuery(ws.id, asked ?? {}, project?.id),
		enabled: asked !== null
	}));
	const answer = $derived(asked === null ? undefined : check.data);
	/** The server's answer has the labels in English; the settings may know them in other languages. */
	const questions = $derived(
		questionsIn(
			answer?.questions ?? [],
			settings.ok ? (settings.settings?.translations as AppTranslations | undefined) : undefined,
			getLocale()
		)
	);

	// Which service is the web page: asked while the file leaves it open, and shown until the file
	// is one that does not. Of one service with several ports it is the first, unless changed.
	let offered = $state.raw<AppCheck['web_choices']>([]);
	const page = $derived.by(() => {
		const first = answer?.web[0];
		return web || (first ? `${first.service}:${first.port}` : '');
	});
	$effect(() => {
		if (!answer) return;
		if (answer.web_choices.length > 0) offered = answer.web_choices;
		else if (!answer.web.some((one) => `${one.service}:${one.port}` === web)) {
			offered = [];
			web = '';
		}
	});

	/** A file that is changed has often nothing left to ask: then there is no card for it. */
	const asks = $derived(
		(answer?.questions.length ?? 0) + (answer?.variables.length ?? 0) + offered.length > 0
	);

	/** What the last press of the button was refused for, until the text changes. */
	let refused = $state.raw<{ text: string; findings: readonly ComposeFinding[] } | null>(null);
	const unreadable = $derived(
		check.error instanceof ApiError && hasCode(check.error, 'compose_invalid')
			? check.error.findings
			: []
	);
	const errors = $derived(
		(refused && refused.text === compose + settingsText
			? refused.findings
			: check.isError
				? unreadable
				: (answer?.errors ?? [])
		).filter((one) => one.code !== 'needs_answer')
	);
	const notes = $derived(
		check.isError ? [] : (answer?.notes ?? []).filter((one) => one.code !== 'too_much_memory')
	);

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
		const missing: Record<string, string> = Object.fromEntries(
			unanswered(questions, values).map((one) => [`values.${one.name}`, m.field_required()])
		);
		if (!project && !name.trim()) missing.name = m.field_required();
		if (offered.length > 0 && !page) missing.web = m.apps_web_required();
		if (!form.setFields(missing)) return;
		const sent = {
			compose,
			...(source.settings ? { settings: source.settings } : {}),
			values: answers([...questions, ...(answer?.variables ?? [])], values)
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
						await installApp(ws.id, { ...sent, managed: { ...managed }, name: name.trim() })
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
				{:else if check.isError && unreadable.length === 0}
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
			{#if !project || asks}
				<Card title={m.nav_settings()}>
					<div class="grid gap-5">
						<AppAnswers
							bind:name={() => name, (value) => (typed = value)}
							bind:values
							bind:managed
							{questions}
							check={answer}
							named={!project}
							own
							{form}
						/>
						{#if offered.length > 0}
							<div class="grid gap-1.5">
								<Choice
									name="{uid}-web"
									legend={m.apps_web_question()}
									options={offered.map((one) => ({
										value: `${one.service}:${one.port}`,
										label: `${one.service}:${one.port}`
									}))}
									bind:value={
										() => page,
										(value) => {
											web = value;
											form.clear('web');
										}
									}
								/>
								{#if form.fields.web}
									<p class="text-sm text-danger-text" role="alert">{form.fields.web}</p>
								{/if}
							</div>
						{/if}
					</div>
				</Card>
			{:else}
				<FormError message={form.error} calm={form.calm} />
			{/if}
			<button type="submit" class="sr-only" tabindex="-1" aria-hidden="true"></button>
		</form>
		{#if answer && !check.isError && answer.services.length + answer.databases.length > 0}
			<Card title={project ? m.apps_becomes() : m.apps_creates()}>
				<AppPlan check={answer} pending={check.isFetching || !settled} />
			</Card>
		{/if}
		{#if notes.length > 0}
			<Card title={m.apps_differs()} flush>
				<Findings findings={notes} tone="note" online={go} />
			</Card>
		{/if}
	</div>
</div>
