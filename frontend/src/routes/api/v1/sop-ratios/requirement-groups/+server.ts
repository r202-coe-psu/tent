import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { serviceError, ServiceError, authorizeSession } from '$lib/server/couch-admin';
import { canEditStockParameters, hasShelterScope } from '$lib/auth/roles';
import { now } from '$lib/db/model';
import { AUDIT_EVENTS, computeAuditChanges } from '$lib/features/audit-log/server';
import { recordAudit } from '$lib/server/audit-log';
import { persistQty } from '$lib/utils/qty';
import {
	requirementGroupInputSchema,
	type RequirementGroup,
	type RequirementGroupInput
} from '$lib/features/sop-ratios';
import {
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
} from '$lib/features/sop-ratios/server/requirement-group-configuration.server';

export const prerender = false;

/**
 * CR-260: `requirement_group` is an audited type, but its groups live in `central_ops`, which the
 * worker does not diff, so the BFF records the event once, after the write was applied. A failed
 * audit write is logged by `recordAudit` and never undoes the write (CR-259).
 * `occurred_at` is the `updated_at` of the persisted group (FR-C19), not the time the event is written.
 */
function auditGroupWrite(
	actor: string,
	before: RequirementGroup | null,
	after: RequirementGroup
): Promise<boolean> {
	const statusChanged = !!before && (before.status ?? 'active') !== (after.status ?? 'active');
	const [event, action] = !before
		? ([AUDIT_EVENTS.requirementGroupCreated, 'create'] as const)
		: statusChanged
			? ([AUDIT_EVENTS.requirementGroupStatusChanged, 'status_change'] as const)
			: ([AUDIT_EVENTS.requirementGroupUpdated, 'update'] as const);
	const changes = before ? computeAuditChanges('requirement_group', before, after) : undefined;
	if (changes && changes.length === 0) return Promise.resolve(false);
	return recordAudit({
		actor,
		action,
		event,
		entity: { type: 'requirement_group', id: after._id, label: null },
		shelterCode: after.source === 'SHELTER_OVERRIDE' ? (after.shelter_code ?? null) : null,
		changes,
		occurredAt: after.updated_at
	});
}

async function authorizeCentralSession(cookie: string | null) {
	try {
		return await authorizeSession(cookie);
	} catch (error) {
		if (error instanceof TypeError) {
			throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ระบบกลางไม่พร้อม');
		}
		throw error;
	}
}

function groupId(value: unknown): string {
	if (
		typeof value !== 'string' ||
		!value.startsWith('requirement_group:') ||
		value.length <= 'requirement_group:'.length ||
		value.length > 255 ||
		value.includes('/')
	) {
		throw new ServiceError('VALIDATION', 'รหัสกลุ่มความต้องการไม่ถูกต้อง');
	}
	return value;
}

async function requireShelterRead(cookie: string | null, code: string | null) {
	const caller = await authorizeCentralSession(cookie);
	if (code === null) {
		if (!caller.isSA) throw new ServiceError('FORBIDDEN', 'ต้องระบุศูนย์ที่มีสิทธิ์เข้าถึง');
	} else if (!caller.isSA && !hasShelterScope(caller.roles, code)) {
		throw new ServiceError('FORBIDDEN', 'ไม่มีสิทธิ์อ่านข้อมูลของศูนย์นี้');
	}
	return caller;
}

function effectiveGroups(
	baseline: RequirementGroup[],
	overrides: RequirementGroup[] = []
): RequirementGroup[] {
	const byId = new Map(baseline.map((group) => [group._id, group]));
	for (const group of overrides) byId.set(group._id, group);
	return [...byId.values()];
}

export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const shelterCode = url.searchParams.get('shelterCode');
		await requireShelterRead(request.headers.get('cookie'), shelterCode);
		const config = await getRequirementGroupConfiguration();
		return json({
			groups: effectiveGroups(
				config.baseline,
				shelterCode ? (config.overrides[shelterCode] ?? []) : []
			)
		});
	} catch (error) {
		return serviceError(error);
	}
};

interface SaveBody {
	id?: unknown;
	input?: unknown;
	shelterCode?: unknown;
	expectedGroup?: unknown;
}

function parseInput(value: unknown): RequirementGroupInput {
	const parsed = requirementGroupInputSchema.safeParse(value);
	if (!parsed.success) {
		throw new ServiceError(
			'VALIDATION',
			parsed.error.issues[0]?.message ?? 'ข้อมูลกลุ่มไม่ถูกต้อง'
		);
	}
	return parsed.data;
}

export const PUT: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeCentralSession(request.headers.get('cookie'));
		const body = (await request.json().catch(() => ({}))) as SaveBody;
		const id = groupId(body.id);
		const input = parseInput(body.input);
		if (
			body.expectedGroup !== null &&
			(typeof body.expectedGroup !== 'object' || !body.expectedGroup)
		)
			throw new ServiceError('VALIDATION', 'ต้องระบุข้อมูลกลุ่มก่อนแก้ไข');
		const shelterCode = typeof body.shelterCode === 'string' ? body.shelterCode : undefined;
		const isOverride = input.source === 'SHELTER_OVERRIDE';

		if (isOverride) {
			if (!shelterCode || (!caller.isSA && !canEditStockParameters(caller.roles, shelterCode))) {
				throw new ServiceError('FORBIDDEN', 'ไม่มีสิทธิ์แก้กลุ่มเสบียงของศูนย์นี้');
			}
		} else if (!caller.isSA) {
			throw new ServiceError('FORBIDDEN', 'เฉพาะผู้ดูแลระบบที่แก้กลุ่มเสบียงส่วนกลางได้');
		}

		// The group the winning attempt replaced in this scope; none = a new entry for the scope.
		const replaced: { group: RequirementGroup | null } = { group: null };
		const group = await saveRequirementGroupConfiguration(
			(config) => {
				const current = isOverride
					? (config.overrides[shelterCode!] ?? []).find((group) => group._id === id)
					: config.baseline.find((group) => group._id === id);
				const effective =
					current ?? (isOverride ? config.baseline.find((group) => group._id === id) : undefined);
				if (JSON.stringify(effective ?? null) !== JSON.stringify(body.expectedGroup))
					throw new ServiceError('CONFLICT', 'กลุ่มนี้ถูกแก้ไขแล้ว กรุณาโหลดข้อมูลใหม่');
				replaced.group = current ?? null;
				const timestamp = now();
				return {
					_id: id,
					type: 'requirement_group',
					schema_v: 2,
					name: input.name,
					standard_uom: input.standard_uom,
					status: input.status ?? current?.status ?? 'active',
					item_maps: (input.item_maps ?? []).map((map) => ({
						...map,
						conversion_factor: persistQty(map.conversion_factor),
						...(map.share_percent === undefined
							? {}
							: { share_percent: persistQty(map.share_percent) })
					})),
					source: isOverride ? 'SHELTER_OVERRIDE' : 'SPHERE_BASELINE',
					...(isOverride ? { shelter_code: shelterCode } : {}),
					created_at: current?.created_at ?? timestamp,
					updated_at: timestamp,
					created_by: current?.created_by ?? caller.name,
					updated_by: caller.name
				};
			},
			isOverride ? shelterCode : undefined
		);
		await auditGroupWrite(caller.name, replaced.group, group);
		return json({ group });
	} catch (error) {
		return serviceError(error);
	}
};

interface StatusBody {
	id?: unknown;
	status?: unknown;
	shelterCode?: unknown;
}

export const PATCH: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeCentralSession(request.headers.get('cookie'));
		const body = (await request.json().catch(() => ({}))) as StatusBody;
		const id = groupId(body.id);
		if (body.status !== 'active' && body.status !== 'inactive') {
			throw new ServiceError('VALIDATION', 'สถานะกลุ่มความต้องการไม่ถูกต้อง');
		}
		const shelterCode = typeof body.shelterCode === 'string' ? body.shelterCode : undefined;
		if (shelterCode && !caller.isSA && !canEditStockParameters(caller.roles, shelterCode)) {
			throw new ServiceError('FORBIDDEN', 'ไม่มีสิทธิ์แก้กลุ่มเสบียงของศูนย์นี้');
		}
		const { before, after } = await setRequirementGroupConfigurationStatus(
			id,
			body.status,
			shelterCode,
			caller.isSA,
			caller.name
		);
		await auditGroupWrite(caller.name, before, after);
		return json({ ok: true });
	} catch (error) {
		return serviceError(error);
	}
};
