import { defineEnvVars } from '@sveltejs/kit/env';

/** Build-time configuration. Both values are inlined into the bundle (`static: true`). */
export const variables = defineEnvVars({
	PUBLIC_API_URL: {
		public: true,
		static: true,
		description:
			'Origin of the control plane API, e.g. https://api.example.com. Empty means the dashboard is served by the API itself (same origin).',
		schema: (value) => {
			const raw = (value ?? '').trim();
			if (raw === '') return '';
			const url = new URL(raw);
			if (url.pathname !== '/' || url.search || url.hash) {
				throw new Error(
					'PUBLIC_API_URL must be an origin without a path, e.g. https://api.example.com'
				);
			}
			return url.origin;
		}
	},
	PUBLIC_API_MOCK: {
		public: true,
		static: true,
		description:
			'Set to 1 to run against the in-browser mock of the API contract (development only).',
		schema: (value) => (value === '1' ? '1' : '')
	}
});
