<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { ProjectAuth } from './api';
	import { HEX_COLOUR, inkOn } from './labels';

	/** A drawing of the hosted sign-in page with the settings as they are being edited. */
	let {
		appName,
		accent,
		methods
	}: { appName: string; accent: string; methods: ProjectAuth['methods'] } = $props();

	const colour = $derived(HEX_COLOUR.test(accent) ? accent : '#6b7280');
	const ink = $derived(inkOn(colour));
	const name = $derived(appName.trim() || '…');
	const byEmail = $derived(methods.email_code || methods.password);
</script>

<!-- Its name is the title of the card it stands in. -->
<figure>
	<!-- A picture, not controls: nothing in it takes focus or is announced piece by piece. -->
	<div class="rounded-lg well p-4" inert aria-hidden="true">
		<div class="mx-auto grid max-w-64 gap-3.5 card rounded-xl px-5 py-6 text-center">
			<span
				class="mx-auto flex size-10 items-center justify-center rounded-xl text-base font-semibold shadow-sm"
				style:background-color={colour}
				style:color={ink}
			>
				{(name[0] ?? '').toUpperCase()}
			</span>
			<p class="text-[15px] leading-snug font-semibold wrap-anywhere">
				{m.enduser_preview_title({ app: name })}
			</p>
			{#if methods.google}
				<span
					class="flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-card text-[13px] font-medium"
				>
					<svg
						viewBox="0 0 24 24"
						class="size-4"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
					>
						<circle cx="12" cy="12" r="9" />
						<path d="M12 12h8.5" stroke-linecap="round" />
					</svg>
					{m.enduser_preview_google()}
				</span>
			{/if}
			{#if methods.passkey}
				<span
					class="flex h-9 items-center justify-center rounded-lg border border-line-strong bg-card text-[13px] font-medium"
				>
					{m.passkeys_on()}
				</span>
			{/if}
			{#if (methods.google || methods.passkey) && byEmail}
				<span class="flex items-center gap-2 text-[11px] text-gray-10">
					<span class="h-px flex-1 bg-line"></span>
					{m.enduser_preview_or()}
					<span class="h-px flex-1 bg-line"></span>
				</span>
			{/if}
			{#if byEmail}
				<span
					class="flex h-9 items-center rounded-lg border border-input bg-card px-3 text-left text-[13px] text-placeholder"
				>
					{m.field_email()}
				</span>
				{#if methods.password}
					<span
						class="flex h-9 items-center rounded-lg border border-input bg-card px-3 text-left text-[13px] text-placeholder"
					>
						{m.enduser_method_password()}
					</span>
				{/if}
				<span
					class="flex h-9 items-center justify-center rounded-lg text-[13px] font-medium shadow-sm"
					style:background-color={colour}
					style:color={ink}
				>
					{methods.password ? m.enduser_preview_continue() : m.enduser_preview_code()}
				</span>
				{#if methods.password && methods.email_code}
					<span class="text-[12px] font-medium text-gray-11">{m.enduser_preview_code()}</span>
				{/if}
			{/if}
		</div>
	</div>
</figure>
