import { m } from '#lib/paraglide/messages.js';
import type { AddressProblem } from './address';

export const ADDRESS_PROBLEM: Record<AddressProblem, () => string> = {
	required: m.field_required,
	too_long: m.field_too_long,
	invalid_format: m.git_address_invalid,
	credentials_in_url: m.git_address_credentials,
	private_address: m.field_private_address,
	ssh_address_required: m.git_address_ssh
};
