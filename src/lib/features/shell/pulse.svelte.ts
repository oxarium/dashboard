/**
 * What the vital line knows about the open project, for the rest of the shell: the header's
 * count of what needs you, and the pillars that are broken (a dot beside them in the sidebar).
 * The vital line sets it; the shell only shows it, so it carries no feature code.
 */
export const pulse = $state<{ needs: number | null; broken: string[] }>({
	needs: null,
	broken: []
});
