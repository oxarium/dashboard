<script lang="ts">
	import type { EnvironmentKind } from '#lib/api/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	let { kind, class: className = '' }: { kind: EnvironmentKind; class?: string } = $props();
</script>

<span
	class={cn(
		'inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-xs font-medium',
		kind === 'production'
			? 'border-warning-line bg-warning-subtle text-warning-text'
			: 'border-line-strong bg-gray-3 text-gray-11',
		className
	)}
>
	{kind === 'production' ? m.env_kind_production() : m.env_kind_preview()}
</span>
