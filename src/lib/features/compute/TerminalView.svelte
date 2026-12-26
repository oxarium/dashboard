<script lang="ts">
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { theme } from '#lib/theme.svelte.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { FitAddon } from '@xterm/addon-fit';
	import { Terminal, type ITheme } from '@xterm/xterm';
	import '@xterm/xterm/css/xterm.css';
	import { tick, untrack } from 'svelte';
	import { computeKeys, servicesQuery, type ServiceRuntime } from './api';
	import { hasTerminal, terminalEnd } from './status';
	import { openTerminal, type TerminalEnd } from './terminal';
	import { withConstructedRules } from './terminal-rules';

	/** A shell in a running container of one of the environment's services. */
	let {
		environmentId,
		environmentName,
		production
	}: { environmentId: string; environmentName: string; production: boolean } = $props();

	const FONT = '"Geist Mono", ui-monospace, Menlo, Consolas, monospace';
	const FONT_PX = 13;

	const shell = useShell();
	// Whoever has a shell reads every variable of the app (exec.md, "Who").
	const allowed = $derived(shell.can(production ? 'admin' : 'developer'));
	const services = createQuery(() => ({ ...servicesQuery(environmentId), enabled: allowed }));
	const offered = $derived((services.data ?? []).filter(hasTerminal));

	/** The service's menu names the one it leads here for: that one opens by itself. */
	const asked = page.url.searchParams.get('service');
	let chosen = $state('');
	const service = $derived(
		offered.find((one) => one.service_id === chosen) ??
			offered.find((one) => one.service_name === asked) ??
			offered[0]
	);
	const instances = $derived(service?.instances.filter((one) => one.state === 'running') ?? []);
	let instance = $state('');
	const place = $derived(instances.findIndex((one) => one.id === instance));

	let phase = $state<'idle' | 'connecting' | 'live' | 'over'>('idle');
	let end = $state<TerminalEnd>();
	/** Why the last one did not open. */
	let refusal = $state<unknown>();
	let opener = $state<HTMLElement | null>(null);
	/** Which opening is on the screen; 0 while there is none. A new one is a new terminal. */
	let opening = $state(0);
	let openings = 0;
	let terminal = $state.raw<Terminal>();

	async function connect() {
		phase = 'connecting';
		end = undefined;
		refusal = undefined;
		opening = 0;
		// A letter is measured once, when the terminal opens: in its own face, not in the fallback.
		await document.fonts.load(`${FONT_PX}px "Geist Mono"`).catch(() => undefined);
		opening = ++openings;
	}
	/** The page as before. The button that was pressed is gone, so the focus goes to the one to open with. */
	async function close() {
		phase = 'idle';
		opening = 0;
		await tick();
		opener?.focus();
	}
	function choose(serviceId: string) {
		chosen = serviceId;
		instance = '';
		if (phase !== 'idle') void connect();
	}
	let led = asked !== null;
	$effect(() => {
		if (!led || service?.service_name !== asked) return;
		led = false;
		void connect();
	});

	/** The console's own colours: the terminal is a part of the page, in both themes. */
	function colours(): ITheme {
		const style = getComputedStyle(document.documentElement);
		const of = (name: string) => style.getPropertyValue(name).trim();
		const dark = theme.resolved === 'dark';
		const [red, green, yellow, blue, magenta, cyan] = [
			of('--red-text'),
			of('--moss-text'),
			of('--amber-text'),
			of('--id-violet-text'),
			of('--id-magenta-text'),
			of('--id-sea-text')
		];
		return {
			background: of('--sheet'),
			foreground: of('--ink'),
			cursor: of('--brand'),
			cursorAccent: of('--sheet'),
			selectionBackground: of('--gray-6'),
			black: of(dark ? '--paper-deep' : '--ink'),
			white: of(dark ? '--ink' : '--gray-6'),
			brightBlack: of('--gray-10'),
			brightWhite: of(dark ? '--ink' : '--sheet'),
			...{ red, green, yellow, blue, magenta, cyan },
			brightRed: red,
			brightGreen: green,
			brightYellow: yellow,
			brightBlue: blue,
			brightMagenta: magenta,
			brightCyan: cyan
		};
	}
	$effect(() => {
		void theme.resolved;
		const on = terminal;
		// After the frame in which the page itself has changed its colours.
		const frame = requestAnimationFrame(() => {
			if (on) on.options.theme = colours();
		});
		return () => cancelAnimationFrame(frame);
	});

	/**
	 * Every key belongs to the shell, but for three things a page has to keep: Escape and then Tab
	 * leaves the terminal, as it leaves an editor; Ctrl+C copies while something is selected; and
	 * Ctrl+V pastes.
	 */
	function keys(on: Terminal): (event: KeyboardEvent) => boolean {
		let escaped = -Infinity;
		return (event) => {
			if (event.type !== 'keydown' || event.key === 'Shift') return true;
			if (event.key === 'Tab' && event.timeStamp - escaped < 2000) return false;
			escaped = event.key === 'Escape' ? event.timeStamp : -Infinity;
			if (!event.ctrlKey || event.altKey || event.metaKey) return true;
			const key = event.key.toLowerCase();
			if (key === 'c' && on.hasSelection()) {
				setTimeout(() => on.clearSelection());
				return false;
			}
			return key !== 'v';
		};
	}

	function screen(host: HTMLElement) {
		return untrack(() => {
			if (!service) return;
			const on = new Terminal({
				theme: colours(),
				fontFamily: FONT,
				fontSize: FONT_PX,
				fontWeightBold: 600,
				lineHeight: 1.25,
				cursorBlink: true,
				minimumContrastRatio: 4.5,
				screenReaderMode: true,
				scrollback: 5000
			});
			const fit = new FitAddon();
			on.loadAddon(fit);
			const clear = withConstructedRules(() => on.open(host));
			on.textarea?.setAttribute(
				'aria-label',
				m.compute_terminal_label({ name: service.service_name })
			);
			on.textarea?.setAttribute('aria-describedby', 'terminal-leave');
			on.attachCustomKeyEventHandler(keys(on));
			fit.fit();
			const session = openTerminal(
				{ environmentId, serviceId: service.service_id, instanceId: instance || null },
				{ cols: on.cols, rows: on.rows },
				{
					started() {
						phase = 'live';
						on.focus();
					},
					output: (bytes, shown) => on.write(bytes, shown),
					ended(how) {
						end = how;
						phase = 'over';
						on.options.disableStdin = true;
						on.options.cursorBlink = false;
						// It may have ended because nothing runs any more, or because nobody is signed in.
						if (how.problem)
							void queryClient.invalidateQueries({
								queryKey: computeKeys.services(environmentId)
							});
					},
					refused(error) {
						refusal = error;
						void close();
					}
				}
			);
			on.onData(session.type);
			on.onBinary(session.report);
			on.onResize(({ cols, rows }) => session.resize(cols, rows));
			const sizes = new ResizeObserver(() => fit.fit());
			sizes.observe(host);
			terminal = on;
			return () => {
				sizes.disconnect();
				session.close();
				on.dispose();
				clear();
			};
		});
	}
</script>

{#if !allowed}
	<EmptyState
		title={production ? m.compute_terminal_role_production() : m.compute_terminal_role()}
	/>
{:else if services.isPending}
	<div class="fill">
		<div class="border-b px-(--edge) py-2" aria-busy="true"><Skeleton class="h-8 w-32" /></div>
	</div>
{:else if services.isError}
	<QueryError error={services.error} retry={() => services.refetch()} />
{:else if !service}
	<EmptyState icon="container" title={m.compute_terminal_none({ env: environmentName })} />
{:else if phase === 'idle'}
	<div class="grid gap-4">
		{#if refusal}<QueryError error={refusal} />{/if}
		<EmptyState icon="container" title={m.compute_terminal_closed()}>
			{#snippet action()}
				<div class="flex flex-wrap items-center gap-2">
					{@render pickers(service)}
					<Button bind:ref={opener} onclick={connect}>{m.compute_terminal_open()}</Button>
				</div>
			{/snippet}
		</EmptyState>
	</div>
{:else}
	<div class="fill">
		<div class="flex flex-wrap items-center gap-2 border-b px-(--edge) py-2">
			{@render pickers(service)}
			{#if phase !== 'over'}
				<div class="ml-auto flex items-center gap-3">
					<p class="flex items-center gap-2 text-[13px] text-gray-11" role="status">
						<span
							class={cn(
								'size-1.5 rounded-full',
								phase === 'live' ? 'bg-success-solid' : 'bg-warning-solid'
							)}
							aria-hidden="true"
						></span>
						{phase === 'live' ? m.compute_terminal_on() : m.compute_logs_live_connecting()}
					</p>
					<Button variant="outline" onclick={close}>{m.action_close()}</Button>
				</div>
			{/if}
		</div>
		<p id="terminal-leave" class="sr-only">{m.compute_terminal_leave()}</p>
		<div class="min-h-48 flex-1 overflow-hidden py-3 pr-1 pl-(--edge)" data-testid="terminal">
			{#key opening}
				{#if opening}<div class="h-full" {@attach screen}></div>{/if}
			{/key}
		</div>
		{#if end}
			<div
				class="flex min-h-10 shrink-0 flex-wrap items-center gap-3 border-t px-(--edge) py-2 text-[13px]"
			>
				<p role="status">{terminalEnd(end)}</p>
				<Button class="ml-auto" size="sm" onclick={connect}>{m.compute_terminal_again()}</Button>
			</div>
		{/if}
	</div>
{/if}

<!-- Which container: the service, and which of its instances while more than one runs. -->
{#snippet pickers(service: ServiceRuntime)}
	<Select.Root type="single" value={service.service_id} onValueChange={choose}>
		<Select.Trigger class="w-auto" aria-label={m.compute_domain_service()}>
			<span class="font-mono text-[13px]">{service.service_name}</span>
		</Select.Trigger>
		<Select.Content>
			{#each offered as option (option.service_id)}
				<Select.Item value={option.service_id} label={option.service_name}>
					<span class="font-mono text-[13px]">{option.service_name}</span>
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	{#if instances.length > 1}
		<Select.Root
			type="single"
			value={instance}
			onValueChange={(value) => {
				instance = value;
				if (phase !== 'idle') void connect();
			}}
		>
			<Select.Trigger class="w-auto" aria-label={m.compute_terminal_instance_label()}>
				{m.compute_terminal_instance({ number: Math.max(place, 0) + 1 })}
			</Select.Trigger>
			<Select.Content>
				{#each instances as option, i (option.id)}
					{@const label = m.compute_terminal_instance({ number: i + 1 })}
					<Select.Item value={option.id} {label}>{label}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	{/if}
{/snippet}
