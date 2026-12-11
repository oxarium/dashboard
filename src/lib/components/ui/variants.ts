import { cn } from '#lib/utils.js';

/**
 * Minimal replacement for tailwind-variants (which added ~13 KB gzip to every route):
 * a base class plus one class string per selected variant, merged with `cn`.
 */
type Config = Record<string, Record<string, string>>;
type Selection<V extends Config> = { [K in keyof V]?: keyof V[K] };

export function variants<V extends Config>(spec: {
	base: string;
	variants: V;
	defaultVariants: { [K in keyof V]: keyof V[K] };
}) {
	return (selection: Selection<V> & { class?: string | undefined } = {}): string =>
		cn(
			spec.base,
			...Object.keys(spec.variants).map((name) => {
				const choice = (selection[name] ?? spec.defaultVariants[name]) as string;
				return spec.variants[name]?.[choice];
			}),
			selection.class
		);
}
