<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { scope } from './scope.svelte.js';
</script>

<!-- Beside the period's own figures, those of the period before. -->
<label class="flex items-center gap-2 text-[13px] text-gray-11">
	<input
		type="checkbox"
		class="accent-[var(--accent-9)]"
		checked={scope.compare !== 'none'}
		onchange={(event) => (scope.compare = event.currentTarget.checked ? 'previous_period' : 'none')}
	/>
	{m.av2_compare()}
</label>
