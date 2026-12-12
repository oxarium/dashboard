<script lang="ts">
	import { describeError, notOnServer } from '#lib/api/errors.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { toast } from 'svelte-sonner';
	import { proofLink } from './api';
	import { fetchProof, ProofError, type ProofKind } from './proof';

	/**
	 * The customer's proof of a bank transfer, shown in the page. The file comes through the API
	 * with the session and is shown from memory (a `blob:` address): the page never loads an
	 * image from another origin. Mount it only while it should be visible; unmounting frees it.
	 */
	let {
		projectId,
		paymentId,
		reference,
		id
	}: { projectId: string; paymentId: string; reference: string; id?: string } = $props();

	type View =
		| { status: 'loading' }
		| { status: 'ready'; kind: ProofKind; url: string }
		| { status: 'error'; error: unknown };
	let view = $state<View>({ status: 'loading' });
	let attempt = $state(0);

	$effect(() => {
		void attempt;
		const abort = new AbortController();
		let url: string | undefined;
		view = { status: 'loading' };
		fetchProof(projectId, paymentId, abort.signal).then(
			(proof) => {
				if (abort.signal.aborted) return;
				url = URL.createObjectURL(proof.blob);
				view = { status: 'ready', kind: proof.kind, url };
			},
			(error: unknown) => {
				if (!abort.signal.aborted) view = { status: 'error', error };
			}
		);
		return () => {
			abort.abort();
			if (url) URL.revokeObjectURL(url);
		};
	});

	const EXTENSION: Record<ProofKind, string> = {
		'image/jpeg': 'jpg',
		'image/png': 'png',
		'application/pdf': 'pdf'
	};
	const fileName = (kind: ProofKind) =>
		`proof-${reference.replace(/[^A-Za-z0-9_-]+/g, '-')}.${EXTENSION[kind]}`;

	// A server without the file endpoint still has the short-lived link: open that in a new tab.
	let opening = $state(false);
	async function openElsewhere() {
		// The tab is opened by the click itself, then pointed at the link.
		const tab = window.open('about:blank', '_blank');
		if (tab) tab.opener = null;
		opening = true;
		try {
			const { url } = await proofLink(projectId, paymentId);
			if (url.startsWith('https://') && tab) tab.location.replace(url);
			else tab?.close();
		} catch (error) {
			tab?.close();
			toast.error(describeError(error));
		} finally {
			opening = false;
		}
	}
</script>

<div {id} class="grid gap-2.5 rounded-xl well p-3">
	{#if view.status === 'loading'}
		<div aria-busy="true">
			<Skeleton class="h-56 w-full rounded-lg" />
			<span class="sr-only" role="status">{m.billing_proof_loading()}</span>
		</div>
	{:else if view.status === 'error'}
		{#if view.error instanceof ProofError}
			<p class="text-[13px] text-gray-11" role="alert">
				{view.error.reason === 'size' ? m.billing_proof_too_large() : m.billing_proof_unreadable()}
			</p>
		{:else if notOnServer(view.error)}
			<p class="text-[13px] text-gray-11">{m.billing_proof_elsewhere()}</p>
			<Button
				variant="outline"
				size="sm"
				class="justify-self-start"
				disabled={opening}
				onclick={openElsewhere}
			>
				<ExternalLinkIcon aria-hidden="true" />
				{m.billing_proof_open()}
			</Button>
		{:else}
			<QueryError error={view.error} retry={() => attempt++} />
		{/if}
	{:else}
		{#if view.kind === 'application/pdf'}
			<p class="text-[13px] text-gray-11">{m.billing_proof_pdf()}</p>
		{:else}
			<img
				src={view.url}
				alt={m.billing_proof_alt({ reference })}
				class="max-h-[28rem] w-full rounded-lg border border-line bg-background object-contain"
			/>
		{/if}
		<Button
			variant="outline"
			size="sm"
			class="justify-self-start"
			href={view.url}
			download={fileName(view.kind)}
		>
			<DownloadIcon aria-hidden="true" />
			{m.action_download()}
		</Button>
	{/if}
</div>
