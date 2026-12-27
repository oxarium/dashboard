<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import type { Deployment } from './api';
	import { createDeployment } from './definitions-api';
	import { keepOnDisk, type FileBeside } from './disks';
	import ServiceSettings from './ServiceSettings.svelte';

	/**
	 * A service keeps its data in a file beside its code, and the next deployment begins without it.
	 * One step puts it on a disk. Where only the code knows the file, somebody names its folder.
	 */
	let {
		file,
		deployment,
		may,
		onstarted,
		class: className = ''
	}: {
		file: FileBeside;
		/** The one that serves, whose build has found the file. */
		deployment: Deployment;
		/** Whoever sees this may deploy, and no other deployment is on its way. */
		may: boolean;
		/** The deployment that brings the disk. */
		onstarted: (deployment: { id: string }) => unknown;
		class?: string;
	} = $props();

	let asking = $state(false);
	let settings = $state(false);
	const name = $derived(file.service_name);
	/** The console can ask for a build of the repository, not for one of somebody's own folder. */
	const again = $derived(deployment.source.type === 'git');

	async function keep() {
		const { path } = file;
		if (path === null) return;
		const { project_id, environment_id, git } = deployment;
		if (!(await keepOnDisk(project_id, environment_id, { ...file, path }))) {
			toast.info(m.db_change_pending());
		} else if (again) {
			const branch = git?.branch ? { branch: git.branch } : {};
			await onstarted(await createDeployment(environment_id, { type: 'git', ...branch }));
		} else {
			toast.success(m.definitions_next_deploy());
		}
	}
</script>

<div
	class={['flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]', className]}
	data-testid="file-beside"
>
	<p class="flex min-w-0 flex-1 basis-56 items-baseline gap-2">
		<span class="dot text-amber" aria-hidden="true"></span>
		<span class="min-w-0">{m.compute_deploy_disk({ name })}</span>
	</p>
	{#if may}
		<Button
			size="sm"
			variant="outline"
			onclick={() => {
				if (file.path === null) settings = true;
				else asking = true;
			}}
		>
			{file.path === null ? m.definitions_disk_add() : m.disk_keep()}
		</Button>
	{/if}
</div>

<ConfirmDialog
	bind:open={asking}
	tone="default"
	title={m.disk_keep_title({ name })}
	description={(again ? m.disk_keep_text : m.disk_keep_text_next)({ name, path: file.path ?? '' })}
	confirmLabel={again ? m.compute_deploy_again() : m.definitions_disk_add()}
	onConfirm={keep}
/>
<ServiceSettings bind:open={settings} projectId={deployment.project_id} {name} />
