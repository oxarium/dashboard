/**
 * What the open project's pulse knows, for the rest of the shell: the header's count of what
 * needs you, the pillars that are broken (a dot beside them in the sidebar), and whether its
 * services have disks (then it has backups of them). ProjectPulse sets it; the shell only shows
 * it, so it carries no feature code.
 */
export const pulse = $state<{ needs: number | null; broken: string[]; disks: boolean }>({
	needs: null,
	broken: [],
	disks: false
});
