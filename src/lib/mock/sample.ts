// The demo as a small, calm shop, for the README pictures (`oxarium-mock-sample=shop`, set by
// e2e/readme-shots.e2e.ts): what a one-server shop really uses and earns, so a careful reader does not
// trip over sample numbers. Without the flag the demo keeps its own.
export const shop = () =>
	typeof sessionStorage !== 'undefined' && sessionStorage.getItem('oxarium-mock-sample') === 'shop';

/** What one instance of each Storefront service uses. */
export const SHOP_MEMORY_MIB: Record<string, number> = { web: 61, api: 58, worker: 44 };
