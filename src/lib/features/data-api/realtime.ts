import { m } from '#lib/paraglide/messages.js';

/** One of the two switches of Realtime, as it is sent. */
export type RealtimeChange = { realtime: boolean } | { realtime_private_only: boolean };

type Question = {
	title: string;
	body: string;
	confirm: string;
	/** Something that is open ends. */
	ends: boolean;
};

/** What the dialog says before a switch of Realtime. `privateOnly`: public channels are refused now. */
export function realtimeQuestion(change: RealtimeChange, privateOnly: boolean): Question {
	if ('realtime_private_only' in change)
		return change.realtime_private_only
			? {
					title: m.data_api_private_only_on_title(),
					body: m.data_api_private_only_on_body(),
					confirm: m.data_api_turn_on(),
					ends: true
				}
			: {
					title: m.data_api_private_only_off_title(),
					body: m.data_api_realtime_risk(),
					confirm: m.data_api_private_only_off(),
					ends: false
				};
	return change.realtime
		? {
				title: m.data_api_realtime_on_title(),
				body: `${privateOnly ? m.data_api_private_only_body() : m.data_api_realtime_risk()} ${m.data_api_realtime_rows()}`,
				confirm: m.data_api_turn_on(),
				ends: false
			}
		: {
				title: m.data_api_realtime_off_title(),
				body: m.data_api_realtime_off_body(),
				confirm: m.data_api_turn_off(),
				ends: true
			};
}
