<script lang="ts">
	import { page } from '$app/state';
	import ImportDetail from '#lib/features/imports/ImportDetail.svelte';

	const importId = $derived(page.params.import ?? '');
</script>

{#key importId}
	<ImportDetail {importId} />
{/key}
