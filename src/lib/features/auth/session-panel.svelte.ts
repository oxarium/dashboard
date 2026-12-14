/**
 * The session ended under an open page. The shell covers the page with the sign-in panel and
 * leaves it as it is, so nothing half done is lost (`installed`: the shell is there to do so).
 */
export const sessionPanel = $state({ installed: false, open: false });
