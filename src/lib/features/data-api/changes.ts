import { formatNumber } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type { DataApi, DataApiSetting } from './api';
import { LIMITS, limitText } from './limits';

export type Change = {
	field: string;
	label: string;
	/** As it is now; missing where it stays, or where nobody has chosen yet. */
	from: string | undefined;
	to: string;
	/** What the new value can cost, where it can. */
	risk?: string;
};

const onOff = (on: boolean) => (on ? m.data_api_state_on() : m.data_api_state_off());

/**
 * What a token's request changes, in the words of the card. The switch itself is the dialog's
 * title. Switching on also says the schemas and whether the app's server skips RLS when they
 * stay as they are: the two decide what is open afterwards.
 */
export function changesOf(now: DataApi, asked: DataApiSetting): Change[] {
	const turningOn = asked.enabled && !now.enabled;
	const changes: Change[] = [];
	const say = <T>(
		field: string,
		label: string,
		was: T,
		wanted: T,
		text: (value: NonNullable<T>) => string,
		options: { always?: boolean; risk?: string } = {}
	) => {
		if (wanted === null || wanted === undefined) return;
		const same = JSON.stringify(was) === JSON.stringify(wanted);
		if (same && !options.always) return;
		changes.push({
			field,
			label,
			from: same || was === null || was === undefined ? undefined : text(was),
			to: text(wanted),
			...(options.risk ? { risk: options.risk } : {})
		});
	};
	say('schemas', m.data_api_schemas(), now.schemas, asked.schemas, (list) => list.join(', '), {
		always: turningOn
	});
	say(
		'server_bypasses_rls',
		m.data_api_server_bypass(),
		now.server_bypasses_rls,
		asked.server_bypasses_rls,
		onOff,
		{
			always: turningOn,
			risk: asked.server_bypasses_rls
				? m.data_api_server_skips_risk()
				: m.data_api_server_obeys_risk()
		}
	);
	say('auto_rls', m.data_api_auto_rls(), now.auto_rls, asked.auto_rls, onOff);
	// Said where a change lets everybody into the public channels, by whichever of the two switches.
	const open = asked.realtime && !asked.realtime_private_only;
	const risk = open ? { risk: m.data_api_realtime_risk() } : {};
	say('realtime', m.data_api_realtime(), now.realtime, asked.realtime, onOff, risk);
	say(
		'realtime_private_only',
		m.data_api_private_only(),
		now.realtime_private_only,
		asked.realtime_private_only,
		onOff,
		risk
	);
	say('max_rows', m.data_api_max_rows(), now.max_rows, asked.max_rows, (n) => formatNumber(n));
	say(
		'anon_exact_count',
		m.data_api_anon_count(),
		now.anon_exact_count,
		asked.anon_exact_count,
		onOff
	);
	for (const { field, label } of LIMITS)
		say(field, `${m.data_api_limit()}: ${label()}`, now[field], asked[field], limitText);
	return changes;
}

/** The schemas that a request opens: all of them with the switch, afterwards only new ones. */
export function schemasOpened(now: DataApi, asked: DataApiSetting): string[] {
	if (!asked.enabled) return [];
	return now.enabled ? asked.schemas.filter((name) => !now.schemas.includes(name)) : asked.schemas;
}
