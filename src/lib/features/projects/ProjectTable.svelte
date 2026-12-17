<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';

	let { projects, workspace }: { projects: Project[]; workspace: string } = $props();
</script>

<div>
	<Table.Root class={IN_CARD}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.field_name()}</Table.Head>
				<Table.Head class="hidden sm:table-cell">{m.field_slug()}</Table.Head>
				<Table.Head class="w-40 text-right">{m.field_updated()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each projects as project (project.id)}
				<Table.Row class="relative">
					<Table.Cell class="font-medium">
						<a
							href={to.project(workspace, project.id)}
							class="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
						>
							{project.name}
						</a>
					</Table.Cell>
					<Table.Cell class="hidden font-mono text-[12.5px] text-gray-11 sm:table-cell">
						{project.slug}
					</Table.Cell>
					<Table.Cell class="text-right text-gray-11">
						<RelativeTime iso={project.updated_at} class="relative z-10" />
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
