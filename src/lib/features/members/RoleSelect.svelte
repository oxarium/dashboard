<script lang="ts">
	import type { Role } from '#lib/api/types.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { roleLabel } from './roles';

	let {
		value,
		roles,
		label,
		disabled = false,
		size = 'sm',
		id,
		onchange
	}: {
		value: Role;
		roles: Role[];
		label: string;
		disabled?: boolean;
		size?: 'sm' | 'default';
		id?: string;
		onchange: (role: Role) => void;
	} = $props();
</script>

<Select.Root
	type="single"
	{value}
	{disabled}
	onValueChange={(next) => next && next !== value && onchange(next as Role)}
>
	<Select.Trigger {size} {id} aria-label={label} class="min-w-28">
		{roleLabel(value)}
	</Select.Trigger>
	<Select.Content>
		{#each roles as role (role)}
			<Select.Item value={role} label={roleLabel(role)}>{roleLabel(role)}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
