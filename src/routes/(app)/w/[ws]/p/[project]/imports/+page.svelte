<script lang="ts">
	import ImportsView from '#lib/features/imports/ImportsView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';

	const shell = useShell();
</script>

{#key shell.project?.id}
	<ImportsView />
{/key}
