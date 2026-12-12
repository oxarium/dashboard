import { twMerge as full } from 'tailwind-merge';
import { describe, expect, it } from 'vitest';
import { twMerge } from './tw-merge';
import { cn } from './utils';

// Classes written in src/ (the table knows no others: see scripts/tw-merge.mjs), of the kinds
// the components pass through `cn`: sizes, spacing, colour, type, borders,
// layout, state variants, arbitrary values.
const CLASSES = `
	p-2 p-5 px-2 px-5 py-1.5 pt-4 pl-8 mx-auto mt-1 -mt-px gap-2 gap-x-4 gap-y-1
	w-full w-auto w-fit w-14 min-w-0 min-w-40 max-w-md max-w-2xl h-9 h-40 max-h-48 size-4 size-9 size-[18px]
	flex grid block hidden inline-flex contents flex-1 flex-wrap shrink-0 items-center items-baseline
	justify-end justify-center content-start grid-cols-2 grid-cols-[minmax(0,1fr)] col-span-2
	text-sm text-base text-xs text-[13px] text-[12.5px] text-foreground text-gray-11 text-danger-text
	text-accent-text text-right text-center font-medium font-semibold font-mono leading-tight tabular-nums
	truncate underline underline-offset-4 uppercase tracking-wide
	bg-card bg-gray-3 bg-transparent bg-accent/10 border border-t border-line border-danger/40 border-0
	rounded rounded-md rounded-lg rounded-xl rounded-full shadow-xs shadow-[var(--elev-xs),var(--edge)] shadow-none
	ring-2 ring-ring outline-none opacity-60 opacity-100 transition-opacity transition-colors
	relative absolute sticky top-1/2 left-2.5 inset-0 z-10 overflow-y-auto overflow-hidden
	cursor-pointer pointer-events-none select-all sr-only
	hover:underline hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50
	sm:max-w-md sm:grid-cols-2 sm:w-auto sm:flex-1 dark:bg-gray-2 has-focus-visible:ring-2
	-translate-y-1/2 translate-x-0 data-[state=open]:bg-gray-3 aria-invalid:border-danger
	[appearance:textfield] card well hollow
`
	.split(/\s+/)
	.filter(Boolean);

describe('cn', () => {
	it('lets a later class replace an earlier one of the same kind', () => {
		expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
		expect(cn('w-fit', 'w-full')).toBe('w-full');
		expect(cn('text-sm text-gray-11', 'text-foreground')).toBe('text-sm text-foreground');
		expect(cn('rounded-md', false, undefined, 'rounded-full')).toBe('rounded-full');
		expect(cn('px-2 py-1', 'p-4')).toBe('p-4');
		expect(cn('hover:underline', 'hover:no-underline')).toBe('hover:no-underline');
		expect(cn('size-4', 'size-[18px]')).toBe('size-[18px]');
	});
	it('keeps classes it does not know', () => {
		expect(cn('card', 'card-lift', 'well')).toBe('card card-lift well');
	});
});

describe('the reduced class table', () => {
	it('merges every pair of these classes as the full library does', () => {
		const different: string[] = [];
		for (const a of CLASSES) {
			for (const b of CLASSES) {
				const pair = `${a} ${b}`;
				if (twMerge(pair) !== full(pair)) different.push(pair);
			}
		}
		expect(different).toEqual([]);
	});
});
