import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';
import type { ComponentName, ComponentStatus, IncidentState } from './api';

export const COMPONENT: Record<ComponentName, () => string> = {
	api: m.status_component_api,
	database_routing: m.status_component_database_routing,
	app_routing: m.status_component_app_routing,
	builds: m.status_component_builds,
	auth: m.status_component_auth,
	payments: m.status_component_payments
};

export const INCIDENT: Record<IncidentState, () => string> = {
	investigating: m.status_incident_investigating,
	identified: m.status_incident_identified,
	monitoring: m.status_incident_monitoring,
	resolved: m.status_incident_resolved
};

export const statusView = (status: ComponentStatus): StatusView =>
	status === 'operational'
		? { tone: 'success', label: m.status_operational() }
		: status === 'degraded'
			? { tone: 'warning', label: m.status_degraded() }
			: { tone: 'danger', label: m.status_outage() };

/** An open incident waits for someone until it is only being watched. */
export const incidentView = (state: IncidentState): StatusView => ({
	tone: state === 'resolved' ? 'neutral' : state === 'monitoring' ? 'progress' : 'warning',
	label: INCIDENT[state]()
});
