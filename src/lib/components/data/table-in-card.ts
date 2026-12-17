/**
 * A `Table.Root` inside a `Card flush`: the first and last cells keep the card's own padding,
 * a light header row, 48 px rows, and no line under the last one (the card's edge is there).
 */
export const IN_CARD = [
	'[&_th]:h-10 [&_th]:bg-gray-2 [&_th]:font-medium',
	'[&_td]:h-12 [&_td]:py-2',
	'[&_th:first-child]:pl-5 [&_td:first-child]:pl-5',
	'[&_th:last-child]:pr-5 [&_td:last-child]:pr-5',
	'[&_tbody_tr:last-child]:border-b-0'
].join(' ');
