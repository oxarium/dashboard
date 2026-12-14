<script lang="ts">
	import type { EnvironmentKind } from '#lib/api/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let { kind, class: className = '' }: { kind: EnvironmentKind; class?: string } = $props();
</script>

<!-- The kind of an environment is a word, not a state: no colour. -->
<span class={cn('shrink-0 text-[13px] text-gray-11', className)}>
	{kind === 'production' ? m.env_kind_production() : m.env_kind_preview()}
</span>
