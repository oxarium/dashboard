<script lang="ts">
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { fetchProof, fetchProofFrom, ProofError, type ProofKind } from './proof';

	/**
	 * The customer's proof of a bank transfer, shown in the page. The file comes through the API
	 * with the session and is shown from memory (a `blob:` address): the page never loads an
	 * image from another origin. Mount it only while it should be visible; unmounting frees it.
	 * `source`: another API path that streams the proof, in place of the project's payment.
	 */
	let {
		projectId = '',
		paymentId = '',
		source,
		reference,
		id
	}: {
		projectId?: string;
		paymentId?: string;
		source?: string;
		reference: string;
		id?: string;
	} = $props();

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
		(source
			? fetchProofFrom(source, abort.signal)
			: fetchProof(projectId, paymentId, abort.signal)
		).then(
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
</script>

<div {id} class="grid gap-2.5 border-t border-line pt-4">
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
				class="mx-auto max-h-[min(28rem,45vh)] max-w-full rounded-lg border border-line bg-background"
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
