/**
 * Platform master seed: master_data + config:app + catalog/SOP/food-sphere.
 */
import { APP_CONFIG_DEFAULTS, APP_CONFIG_DOC_ID } from '$lib/features/shared/domain/app-config';
import { DEFAULT_PUBLIC_PORTAL_CONFIG } from '$lib/features/public-portal/domain/config.fixture';
import {
	enforceOneDefault,
	masterDocId,
	type MasterData,
	type MasterDataItem
} from '$lib/features/master-data/domain';
import {
	createInitialProfile,
	SOP_MASTER_SCHEMA_VERSION,
	sopMasterSchema
} from '$lib/features/sop-ratios/domain/sop-ratio';
import { validRatios } from '$lib/features/sop-ratios/domain/sop-ratio.fixture';
import { DEFAULT_FOOD_SPHERE_STANDARDS } from '$lib/features/sop-ratios/domain/food-sphere.fixture';
import { DEFAULT_REPLENISHMENT_POLICIES } from '$lib/features/sop-ratios/domain/replenishment-policy.fixture';
import { DEFAULT_REQUIREMENT_GROUPS } from '$lib/features/sop-ratios/domain/requirement-group.fixture';
import { now } from '$lib/db/model';
import { ulid } from '$lib/db/ulid';
import { LEGACY_CENTRAL_MEMBER_ROLES } from '$lib/server/central-db-security';
import { bulkDocs, couchReq, ensureDb, putDoc, setSecurity } from './couch';
import { MASTER_DATA_DEFS } from './master-defs';
import { type MasterLookup } from './types';
import {
	FALLBACK_UNIT_DEFINITIONS,
	isCanonicalUnitCode,
	isLegacyUnitLabel,
	type FallbackUnitDef
} from '$lib/features/catalog/domain/unit-of-measure';
import { SYSTEM_ITEM_CATEGORIES } from '$lib/features/catalog/domain/catalog';

const canonicalUnitCodes = new Set(FALLBACK_UNIT_DEFINITIONS.map((unit) => unit.code));
const legacySeedBaseUnits = new Set(['kit', 'tent']);

function itemLabelTh(item: { label_th?: string; label?: string }): string {
	return (item.label_th ?? item.label ?? '').trim();
}

function isKnownSeedUnitCode(
	value: unknown,
	existingUnitCodes: ReadonlySet<string>
): value is string {
	if (typeof value !== 'string') return false;
	const code = value.trim();
	return canonicalUnitCodes.has(code) || existingUnitCodes.has(code);
}

function normalizeKnownSeedUnitCode(
	value: unknown,
	existingUnitCodes: ReadonlySet<string>
): string | undefined {
	return isKnownSeedUnitCode(value, existingUnitCodes) ? value.trim() : undefined;
}

function normalizeLegacyBaseUnit(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	return isLegacyUnitLabel(trimmed) || legacySeedBaseUnits.has(trimmed) ? trimmed : undefined;
}

export function assertItemMasterSeedUomCodes(
	doc: Record<string, unknown>,
	existingUnitCodes: ReadonlySet<string> = new Set()
): void {
	const itemName = typeof doc.name === 'string' ? doc.name : doc._id;
	const assertCode = (value: unknown, field: string) => {
		if (value === undefined || value === null || value === '') return;
		if (isKnownSeedUnitCode(value, existingUnitCodes)) return;
		if (field === 'base_unit' && normalizeLegacyBaseUnit(value)) return;
		throw new Error(`Invalid UOM code in ${itemName}.${field}: ${String(value)}`);
	};

	assertCode(doc.base_unit, 'base_unit');
	assertCode(doc.default_inventory_uom, 'default_inventory_uom');
	assertCode(doc.default_issue_uom, 'default_issue_uom');
	if (doc.conversions === undefined) return;
	if (!Array.isArray(doc.conversions)) {
		throw new Error(`Invalid conversions in ${itemName}: expected an array`);
	}
	for (const [index, conversion] of doc.conversions.entries()) {
		if (!isRecord(conversion)) {
			throw new Error(`Invalid conversion in ${itemName}.conversions[${index}]`);
		}
		assertCode(conversion.uom_name, `conversions[${index}].uom_name`);
	}
}

type ExistingItemMasterSeedRef = {
	_id: string;
	_rev?: string;
	base_unit?: unknown;
	default_inventory_uom?: unknown;
	default_issue_uom?: unknown;
	conversions?: unknown;
};

function resolveItemMasterConversions(
	existing: unknown,
	configured: unknown,
	existingUnitCodes: ReadonlySet<string>
): unknown[] {
	const existingConversions = Array.isArray(existing) ? existing : [];
	const configuredConversions = Array.isArray(configured) ? configured : [];

	const existingCodes = existingConversions
		.map((conversion) =>
			isRecord(conversion)
				? normalizeKnownSeedUnitCode(conversion.uom_name, existingUnitCodes)
				: undefined
		)
		.filter((code): code is string => !!code);
	const hasDuplicateCodes = existingCodes.length !== new Set(existingCodes).size;

	// Prefer configured packs when legacy data has ambiguous duplicate UOM codes (e.g. rice bag×5 + bag×50).
	if (configuredConversions.length > 0 && (existingConversions.length === 0 || hasDuplicateCodes)) {
		return configuredConversions;
	}

	const conversions: unknown[] = [];

	for (
		let index = 0;
		index < Math.max(existingConversions.length, configuredConversions.length);
		index++
	) {
		const existingConversion = existingConversions[index];
		const existingCode = isRecord(existingConversion)
			? normalizeKnownSeedUnitCode(existingConversion.uom_name, existingUnitCodes)
			: undefined;
		if (existingCode) {
			conversions.push({ ...existingConversion, uom_name: existingCode });
			continue;
		}
		if (configuredConversions[index] !== undefined) conversions.push(configuredConversions[index]);
	}

	return conversions;
}

function catalogDoc(id: string, type: string, body: Record<string, unknown>, schemaV = 1) {
	const ts = now();
	return {
		_id: id,
		type,
		schema_v: schemaV,
		created_at: ts,
		updated_at: ts,
		created_by: 'seed',
		...body
	};
}

export async function seedMasterData(): Promise<MasterLookup> {
	await ensureDb('registry');
	const ts = now();
	const master = {} as MasterLookup;

	const VG_LEGACY_LABEL_TO_KEY: Record<string, string> = {
		ผู้สูงอายุ: 'elderly_dependent',
		ผู้พิการ: 'disability_other',
		ผู้ป่วยเรื้อรัง: 'chronic_illness'
	};
	const VG_CODE_MIGRATE: Record<string, string> = {
		elderly: 'elderly_dependent',
		disabled: 'disability_other'
	};

	for (const def of MASTER_DATA_DEFS) {
		const id = masterDocId(def.type);
		const { status: getStatus, data } = await couchReq(
			'GET',
			`/registry/${encodeURIComponent(id)}`
		);
		const existing = getStatus === 200 ? (data as MasterData) : null;
		const existingItems = existing?.items ?? [];
		const persistedByLabel = new Map(
			existingItems.map((i) => [itemLabelTh(i as { label_th?: string; label?: string }), i])
		);
		const persistedByCode = new Map(existingItems.map((i) => [i.code, i]));
		if (def.type === 'vulnerable_group' && existing?.items) {
			for (const item of existing.items) {
				const th = itemLabelTh(item as { label_th?: string; label?: string });
				const migratedKey = VG_LEGACY_LABEL_TO_KEY[th] ?? VG_CODE_MIGRATE[item.code];
				if (migratedKey) {
					const target = def.items.find((d) => d.key === migratedKey);
					if (target && !persistedByLabel.has(target.label_th)) {
						persistedByLabel.set(target.label_th, {
							...item,
							label_th: target.label_th,
							label_en: target.label_en,
							code: migratedKey
						});
					}
				}
			}
		}

		const takenCodes = new Set<string>();
		const resolved: Record<string, MasterDataItem> = {};
		const seeded: MasterDataItem[] = def.items.map((d) => {
			const reuseByLabel = persistedByLabel.get(d.label_th);
			const reuseByKey = persistedByCode.get(d.key);
			const reuse = reuseByLabel ?? reuseByKey;
			// Prefer semantic `d.key`. Rewrite seed-owned legacy `item_*` codes on re-seed
			// when the target key is free.
			let code = d.key;
			if (reuse) {
				const reuseCode = reuse.code;
				const isLegacyUlid = /^item_/i.test(reuseCode);
				if (!isLegacyUlid) {
					code = reuseCode;
				} else if (takenCodes.has(d.key) || (persistedByCode.has(d.key) && !reuseByKey)) {
					code = reuseCode;
				} else {
					code = d.key;
				}
			}
			takenCodes.add(code);
			const item: MasterDataItem = {
				code,
				label_th: d.label_th,
				label_en: d.label_en,
				is_default: d.is_default ?? false,
				status: 'active',
				...(d.category ? { category: d.category } : {}),
				...(d.description ? { description: d.description } : {})
			};
			resolved[d.key] = item;
			return item;
		});
		master[def.type] = resolved;

		const seededLabels = new Set(def.items.map((d) => d.label_th));
		const seededKeys = new Set(def.items.map((d) => d.key));
		const seededCodes = new Set(seeded.map((i) => i.code));
		const extras = existingItems.filter((i) => {
			const th = itemLabelTh(i as { label_th?: string; label?: string });
			if (seededLabels.has(th) || seededCodes.has(i.code) || seededKeys.has(i.code)) {
				return false;
			}
			if (def.type === 'vulnerable_group') {
				const migrated = VG_CODE_MIGRATE[i.code] ?? VG_LEGACY_LABEL_TO_KEY[th];
				if (migrated) return false;
			}
			// Drop seed-owned legacy ULID rows that were rewritten to d.key above
			if (/^item_/i.test(i.code) && seededKeys.has(dKeyForLegacy(def, i))) return false;
			return true;
		});
		const items = enforceOneDefault([...seeded, ...extras]);

		await putDoc('registry', {
			_id: id,
			...(existing?._rev ? { _rev: existing._rev } : {}),
			type: 'master_data',
			schema_v: 4,
			master_type: def.type,
			items,
			created_at: existing?.created_at ?? ts,
			updated_at: ts,
			created_by: 'seed'
		});
		const reused = seeded.filter(
			(i) => persistedByLabel.has(i.label_th) || persistedByCode.has(i.code)
		).length;
		console.log(
			`  ✓ registry: master_data ${def.type} (${seeded.length} seeded, ${reused} codes reused` +
				`${extras.length ? `, ${extras.length} existing kept` : ''})`
		);
	}

	return master;
}

function dKeyForLegacy(
	def: (typeof MASTER_DATA_DEFS)[number],
	item: { label_th?: string; label?: string; code: string }
): string {
	const th = itemLabelTh(item);
	return def.items.find((d) => d.label_th === th)?.key ?? '';
}

export async function seedAppConfig(): Promise<void> {
	await ensureDb('registry');
	const ts = now();
	const id = APP_CONFIG_DOC_ID;
	const { status: getStatus } = await couchReq('GET', `/registry/${encodeURIComponent(id)}`);
	if (getStatus === 200) {
		console.log(`  · registry: ${id} already present — left as is`);
		return;
	}

	await putDoc('registry', {
		_id: id,
		type: 'config',
		schema_v: 1,
		...APP_CONFIG_DEFAULTS,
		created_at: ts,
		updated_at: ts,
		created_by: 'seed'
	});
	console.log(`  ✓ registry: ${id} (defaults)`);
}

export const PUBLIC_PORTAL_CONFIG_DOC_ID = 'config:public_portal';

export async function seedPublicPortalConfig(): Promise<void> {
	await ensureDb('registry');
	const ts = now();
	const id = PUBLIC_PORTAL_CONFIG_DOC_ID;
	const { status: getStatus } = await couchReq('GET', `/registry/${encodeURIComponent(id)}`);
	if (getStatus === 200) {
		console.log(`  · registry: ${id} already present — left as is`);
		return;
	}

	await putDoc('registry', {
		_id: id,
		type: 'config',
		schema_v: 1,
		...DEFAULT_PUBLIC_PORTAL_CONFIG,
		created_at: ts,
		updated_at: ts,
		created_by: 'seed'
	});
	console.log(`  ✓ registry: ${id} (defaults)`);
}

async function deployCatalogMangoIndexes(db: string): Promise<void> {
	await couchReq('POST', `/${db}/_index`, {
		index: { fields: ['type', 'name'] },
		name: 'catalog-type-name-idx',
		type: 'json'
	});
	await couchReq('POST', `/${db}/_index`, {
		index: { fields: ['type', 'target_id'] },
		name: 'catalog-type-target-idx',
		type: 'json'
	});
	await couchReq('POST', `/${db}/_index`, {
		index: { fields: ['type', 'target_segment', 'req_group_id', 'effective_date'] },
		name: 'catalog-food-sphere-idx',
		type: 'json'
	});
	await couchReq('POST', `/${db}/_index`, {
		index: { fields: ['type', 'scope_type', 'target_id'] },
		name: 'catalog-replenishment-policy-idx',
		type: 'json'
	});
	console.log(
		`  ✓ ${db}: Mango indexes for sop_profile, audit, food_sphere, replenishment_policy deployed`
	);
}

function buildUnitOfMeasureSeedDoc(
	def: FallbackUnitDef,
	existing?: Record<string, unknown>,
	resetSortOrder = false
): Record<string, unknown> {
	const docId = `unit_of_measure:${def.code}`;

	if (!existing) {
		return catalogDoc(
			docId,
			'unit_of_measure',
			{
				code: def.code,
				label_th: def.label_th,
				...(def.label_th_short ? { label_th_short: def.label_th_short } : {}),
				label_en: def.label_en,
				dimension: def.dimension,
				is_protected: true,
				sort_order: def.sort_order,
				deactivated: def.deactivated ?? false
			},
			1
		);
	}

	return {
		...existing,
		_id: docId,
		type: 'unit_of_measure',
		schema_v: 1,
		code: def.code,
		label_th:
			typeof existing.label_th === 'string' && existing.label_th.trim()
				? existing.label_th
				: def.label_th,
		label_en:
			typeof existing.label_en === 'string' && existing.label_en.trim()
				? existing.label_en
				: def.label_en,
		...(typeof existing.label_th_short === 'string'
			? { label_th_short: existing.label_th_short }
			: def.label_th_short
				? { label_th_short: def.label_th_short }
				: {}),
		dimension: def.dimension,
		is_protected: true,
		// CR-125 A1 (FR-A1-4): keep an admin-arranged order unless the catalog has a collision.
		sort_order:
			!resetSortOrder && typeof existing.sort_order === 'number'
				? existing.sort_order
				: def.sort_order,
		deactivated: typeof existing.deactivated === 'boolean' ? existing.deactivated : false,
		updated_at: now()
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validateExistingUnitOfMeasure(
	def: FallbackUnitDef,
	docId: string,
	data: unknown
): Record<string, unknown> {
	if (!isRecord(data)) {
		throw new Error(`GET ${docId} → catalog returned an invalid document`);
	}
	if (data._id !== docId || data.type !== 'unit_of_measure') {
		throw new Error(`Cannot seed ${docId}: existing document has the wrong type or ID`);
	}
	if (data.code !== def.code) {
		throw new Error(`Cannot seed ${docId}: existing UOM code is immutable`);
	}
	if (typeof data._rev !== 'string' || !data._rev) {
		throw new Error(`Cannot seed ${docId}: existing document has no CouchDB revision`);
	}
	for (const field of ['created_at', 'updated_at', 'created_by'] as const) {
		if (typeof data[field] !== 'string' || !data[field].trim()) {
			throw new Error(`Cannot seed ${docId}: existing document has an invalid ${field}`);
		}
	}
	for (const field of ['label_th', 'label_th_short', 'label_en'] as const) {
		if (field in data && data[field] !== undefined && typeof data[field] !== 'string') {
			throw new Error(`Cannot seed ${docId}: existing document has an invalid ${field}`);
		}
	}
	if (
		'sort_order' in data &&
		data.sort_order !== undefined &&
		typeof data.sort_order !== 'number'
	) {
		throw new Error(`Cannot seed ${docId}: existing document has an invalid sort_order`);
	}
	if (
		'deactivated' in data &&
		data.deactivated !== undefined &&
		typeof data.deactivated !== 'boolean'
	) {
		throw new Error(`Cannot seed ${docId}: existing document has an invalid deactivated flag`);
	}
	if (data.dimension !== def.dimension) {
		throw new Error(`Cannot seed ${docId}: UOM dimension is immutable`);
	}
	return data;
}

/**
 * CR-125 A1 (FR-A1-4): true when `sort_order` repeats across the catalog's UOM docs once the
 * docs this seed is about to create are counted. Custom (non-protected) units take part in
 * the check; only protected units are ever rewritten.
 */
async function hasUnitSortOrderCollision(): Promise<boolean> {
	const startkey = encodeURIComponent(JSON.stringify('unit_of_measure:'));
	const endkey = encodeURIComponent(JSON.stringify('unit_of_measure:\ufff0'));
	const { status, data } = await couchReq(
		'GET',
		`/catalog/_all_docs?startkey=${startkey}&endkey=${endkey}&include_docs=true`
	);
	if (status !== 200) {
		throw new Error(`GET unit_of_measure list → catalog failed (HTTP ${status})`);
	}
	const rows = isRecord(data) && Array.isArray(data.rows) ? data.rows : [];
	const orders = new Map<string, number>();
	for (const row of rows) {
		const doc = isRecord(row) && isRecord(row.doc) ? row.doc : undefined;
		if (!doc || typeof doc._id !== 'string' || doc._deleted === true) continue;
		const def = FALLBACK_UNIT_DEFINITIONS.find(
			(unit) => `unit_of_measure:${unit.code}` === doc._id
		);
		// Same fallback buildUnitOfMeasureSeedDoc applies to a protected doc without sort_order.
		const order = typeof doc.sort_order === 'number' ? doc.sort_order : def?.sort_order;
		if (typeof order === 'number') orders.set(doc._id, order);
	}
	for (const def of FALLBACK_UNIT_DEFINITIONS) {
		const docId = `unit_of_measure:${def.code}`;
		if (!orders.has(docId) && typeof def.sort_order === 'number') {
			orders.set(docId, def.sort_order);
		}
	}
	const values = [...orders.values()];
	return new Set(values).size !== values.length;
}

export async function seedCatalogUnitOfMeasures(): Promise<number> {
	let seededCount = 0;
	const maxAttempts = 3;
	const resetSortOrder = await hasUnitSortOrderCollision();

	for (const def of FALLBACK_UNIT_DEFINITIONS) {
		const docId = `unit_of_measure:${def.code}`;
		let written = false;

		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			const { status, data } = await couchReq('GET', `/catalog/${encodeURIComponent(docId)}`);

			if (status !== 200 && status !== 404) {
				throw new Error(`GET ${docId} → catalog failed (HTTP ${status})`);
			}

			const existing = status === 200 ? validateExistingUnitOfMeasure(def, docId, data) : undefined;
			const next = buildUnitOfMeasureSeedDoc(def, existing, resetSortOrder);
			const put = await couchReq('PUT', `/catalog/${encodeURIComponent(docId)}`, next);

			if (put.status >= 200 && put.status < 300) {
				written = true;
				break;
			}
			if (put.status !== 409 || attempt === maxAttempts) {
				throw new Error(`PUT ${docId} → catalog failed (HTTP ${put.status})`);
			}
		}

		if (!written) {
			throw new Error(
				`PUT ${docId} → catalog conflict did not resolve after ${maxAttempts} attempts`
			);
		}
		seededCount++;
	}

	return seededCount;
}

export async function seedCatalog(): Promise<Map<string, string>> {
	await ensureDb('catalog');
	await setSecurity('catalog', {
		admins: { names: [], roles: ['system_admin'] },
		members: { names: [], roles: [...LEGACY_CENTRAL_MEMBER_ROLES] }
	});

	const ddocId = '_design/access';
	const { status: getStatus, data: existingDdoc } = await couchReq(
		'GET',
		`/catalog/${encodeURIComponent(ddocId)}`
	);
	const rev = getStatus === 200 ? (existingDdoc as { _rev: string })._rev : undefined;
	const validateFn = `function (newDoc, oldDoc, userCtx) {
  if (userCtx.roles.indexOf('_admin') !== -1) {
    return;
  }
  if (newDoc.type === 'requirement_group' || (oldDoc && oldDoc.type === 'requirement_group')) {
    throw({ forbidden: 'requirement_group is managed through the central service' });
  }
  if (oldDoc && oldDoc.type === 'item_category' && oldDoc.is_protected === true) {
    if (newDoc._deleted === true) {
      throw({ forbidden: 'Cannot delete system protected category: ' + oldDoc._id });
    }
    if (newDoc.system_key !== oldDoc.system_key) {
      throw({ forbidden: 'system_key is immutable on protected categories' });
    }
    // CR-140: default_class is editable on protected categories (amends CR-119 FR-04).
    if (newDoc.is_protected !== true) {
      throw({ forbidden: 'is_protected flag cannot be removed' });
    }
  }
  if (userCtx.roles.indexOf('system_admin') !== -1) {
    return;
  }
  if (oldDoc && oldDoc.shelter_code !== newDoc.shelter_code) {
    throw({ forbidden: 'shelter_code is immutable' });
  }
  if (newDoc.shelter_code) {
    var hasScope = userCtx.roles.indexOf('shelter:' + newDoc.shelter_code) !== -1;
    // CR-093 (#832): accept the bare role and the compound {shelter_code}:{role} of THIS doc's shelter.
    var isManager = userCtx.roles.indexOf('shelter_manager') !== -1 ||
      userCtx.roles.indexOf(newDoc.shelter_code + ':shelter_manager') !== -1;
    var isWS = userCtx.roles.indexOf('warehouse_staff') !== -1 ||
      userCtx.roles.indexOf(newDoc.shelter_code + ':warehouse_staff') !== -1;
    // CR-227: donation_staff writes its own shelter's catalog docs (compound role only).
    var isDonationStaff = userCtx.roles.indexOf(newDoc.shelter_code + ':donation_staff') !== -1;
    if (hasScope && (isManager || isWS || isDonationStaff)) {
      // CR-227 R4: donation_staff only creates/edits item_master here and never merges (merge stays SM/WS).
      if (!isManager && !isWS) {
        if (newDoc.type !== 'item_master' || (oldDoc && oldDoc.type !== 'item_master')) {
          throw({ forbidden: 'donation_staff can only write item_master in catalog' });
        }
        if (newDoc.merged_into && !(oldDoc && oldDoc.merged_into === newDoc.merged_into)) {
          throw({ forbidden: 'Only warehouse staff, shelter manager, or system admin can merge items' });
        }
      }
      return;
    }
  }
  throw({ forbidden: 'Only System Admins can write to global catalog documents, and only authorized shelter staff can write local documents.' });
}`;
	await couchReq('PUT', `/catalog/${encodeURIComponent(ddocId)}`, {
		_id: ddocId,
		...(rev ? { _rev: rev } : {}),
		validate_doc_update: validateFn
	});

	const { status: catQueryStatus, data: catAllDocs } = await couchReq(
		'GET',
		'/catalog/_all_docs?include_docs=true'
	);
	const allDocs =
		catQueryStatus === 200 && catAllDocs && typeof catAllDocs === 'object' && 'rows' in catAllDocs
			? (
					catAllDocs as {
						rows: Array<{
							id: string;
							doc?: {
								_id: string;
								_rev?: string;
								type?: string;
								name?: string;
								label?: string;
								code?: unknown;
								base_unit?: unknown;
								default_inventory_uom?: unknown;
								default_issue_uom?: unknown;
								conversions?: unknown;
							};
						}>;
					}
				).rows
			: [];
	const existingCategoriesById = new Map<
		string,
		{ _id: string; _rev?: string; name?: string; description?: string }
	>();
	const existingCategoriesByName = new Map<
		string,
		{ _id: string; _rev?: string; name?: string; description?: string }
	>();
	const existingItemMastersByName = new Map<string, ExistingItemMasterSeedRef>();
	const existingRecipesByLabel = new Map<string, { _id: string; _rev?: string }>();
	const existingUnitCodes = new Set<string>();

	for (const row of allDocs) {
		const doc = row.doc;
		if (!doc) continue;
		if (
			doc.type === 'unit_of_measure' &&
			typeof doc.code === 'string' &&
			isCanonicalUnitCode(doc.code)
		) {
			existingUnitCodes.add(doc.code.trim());
		} else if (doc.type === 'item_category' && doc.name) {
			const ref = {
				_id: doc._id,
				_rev: doc._rev,
				name: doc.name,
				description: (doc as { description?: string }).description
			};
			existingCategoriesById.set(doc._id, ref);
			existingCategoriesByName.set(doc.name, ref);
		} else if (doc.type === 'item_master' && doc.name) {
			existingItemMastersByName.set(doc.name, {
				_id: doc._id,
				_rev: doc._rev,
				base_unit: doc.base_unit,
				default_inventory_uom: doc.default_inventory_uom,
				default_issue_uom: doc.default_issue_uom,
				conversions: doc.conversions
			});
		} else if (doc.type === 'recipe' && doc.label) {
			existingRecipesByLabel.set(doc.label, { _id: doc._id, _rev: doc._rev });
		}
	}

	const legacyCategoryDocsToDelete: Array<{ _id: string; _rev: string }> = [];

	const itemCategories = SYSTEM_ITEM_CATEGORIES.map((def) => {
		const byId = existingCategoriesById.get(def.id);
		const byName =
			existingCategoriesByName.get(def.name) ??
			def.legacy_names.map((n) => existingCategoriesByName.get(n)).find(Boolean);
		const existing = byId ?? byName;

		if (existing && existing._id !== def.id && existing._rev) {
			legacyCategoryDocsToDelete.push({ _id: existing._id, _rev: existing._rev });
		}

		const preserveName = byId?.name ?? byName?.name;
		const preserveDescription = byId?.description ?? byName?.description;

		return catalogDoc(
			def.id,
			'item_category',
			{
				name: preserveName || def.name,
				system_key: def.key,
				default_class: def.default_class,
				description: preserveDescription || def.description,
				is_protected: true,
				deactivated: false,
				...(byId?._rev ? { _rev: byId._rev } : {})
			},
			2
		);
	});

	const itemMasterBase = {
		conversions: [],
		distribution_type: 'recurring',
		dietary: [],
		target_gender: 'ALL',
		age_group: 'ALL'
	} as const;

	const itemMastersDef: Array<{
		name: string;
		category: string;
		base_unit: string;
		type_class: 'CONSUMABLE' | 'DURABLE' | 'EQUIPMENT';
		extra?: Record<string, unknown>;
	}> = [
		{
			name: 'ข้าวสาร',
			category: 'item_category:food',
			base_unit: 'kg',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'bag', multiplier: '50' }],
				default_inventory_uom: 'bag',
				default_issue_uom: 'kg',
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'ไข่ไก่',
			category: 'item_category:food',
			base_unit: 'egg',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '30' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'egg',
				storage_type: 'DRY',
				shelf_life_days: 21
			}
		},
		{
			name: 'ผักรวม',
			category: 'item_category:food',
			base_unit: 'kg',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 5
			}
		},
		{
			name: 'ปลากระป๋อง',
			category: 'item_category:food',
			base_unit: 'can',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [
					{ uom_name: 'pack', multiplier: '10' },
					{ uom_name: 'box', multiplier: '100' }
				],
				default_inventory_uom: 'box',
				default_issue_uom: 'can',
				storage_type: 'DRY',
				shelf_life_days: 730,
				dietary: ['HALAL']
			}
		},
		{
			name: 'เนื้อไก่สด',
			category: 'item_category:food',
			base_unit: 'kg',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 3,
				dietary: ['HALAL']
			}
		},
		{
			name: 'น้ำมันพืช',
			category: 'item_category:food',
			base_unit: 'bottle',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '12' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'bottle',
				storage_type: 'DRY',
				shelf_life_days: 365,
				dietary: ['HALAL']
			}
		},
		{
			name: 'น้ำปลา',
			category: 'item_category:food',
			base_unit: 'bottle',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730,
				dietary: ['HALAL']
			}
		},
		{
			name: 'เกลือ',
			category: 'item_category:food',
			base_unit: 'kg',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 1095
			}
		},
		{
			name: 'น้ำตาลทราย',
			category: 'item_category:food',
			base_unit: 'kg',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'กระเทียม',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'กะเพรา',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ขิง',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'หอมใหญ่',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ตะไคร้',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'เห็ดหูหนู',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ต้นหอม',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'พริกชี้ฟ้าแดง',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'คะน้า',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'กะหล่ำปลี',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ฟักทอง',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'น้ำตาลปิ๊บ',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'ผงปรุงรส',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'ผงพะโล้',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'พริกแกงคั่วกลิ้ง',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'หอมเจียว',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'พริกแห้งทอด',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'วุ้นเส้นแห้ง',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'หมูสามชั้น',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 3
			}
		},
		{
			name: 'หมูสันคอ',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 3
			}
		},
		{
			name: 'พริก',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'พริกไทย',
			category: 'item_category:food',
			base_unit: 'g',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'พริกไทยดำ',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'หอมแดง',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ใบมะกรูด',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'รากผักชี',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'ใบโหระพา',
			category: 'item_category:food',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'มะนาว',
			category: 'item_category:food',
			base_unit: 'fruit',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'CHILLED',
				shelf_life_days: 7
			}
		},
		{
			name: 'มาม่ากึ่งสำเร็จรูป',
			category: 'item_category:food',
			base_unit: 'sachet',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'ซีอิ๊วขาว',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ซีอิ๊วดำ',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ซอสปรุงรส',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ซอสหอยนางรม',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'น้ำมะขามเปียก',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'เต้าเจี้ยว',
			category: 'item_category:food',
			base_unit: 'ml',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'น้ำดื่ม 600 มล.',
			category: 'item_category:water',
			base_unit: 'bottle',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '12' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'bottle',
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'น้ำดื่มถัง 5 ลิตร',
			category: 'item_category:water',
			base_unit: 'bottle',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '4' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'bottle',
				storage_type: 'DRY',
				shelf_life_days: 365
			}
		},
		{
			name: 'สบู่ก้อน',
			category: 'item_category:wash',
			base_unit: 'bar',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '4' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'bar',
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ยาสีฟัน',
			category: 'item_category:wash',
			base_unit: 'tube',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '6' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'tube',
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'แปรงสีฟัน',
			category: 'item_category:wash',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'pack', multiplier: '12' }],
				default_inventory_uom: 'pack',
				default_issue_uom: 'piece',
				storage_type: 'DRY'
			}
		},
		{
			name: 'ผ้าอนามัย',
			category: 'item_category:wash',
			base_unit: 'pack',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '24' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'pack',
				storage_type: 'DRY',
				shelf_life_days: 1095,
				target_gender: 'FEMALE'
			}
		},
		{
			name: 'ผงซักฟอก',
			category: 'item_category:wash',
			base_unit: 'bag',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '12' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'bag',
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ยาพาราเซตามอล 500 มก.',
			category: 'item_category:medical',
			base_unit: 'tablet',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [
					{ uom_name: 'pack', multiplier: '10' },
					{ uom_name: 'box', multiplier: '100' }
				],
				default_inventory_uom: 'box',
				default_issue_uom: 'tablet',
				storage_type: 'CONTROLLED_MED',
				shelf_life_days: 730
			}
		},
		{
			name: 'ชุดทำแผลปฐมพยาบาล',
			category: 'item_category:medical',
			base_unit: 'set',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '10' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'set',
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'แอลกอฮอล์ล้างแผล 70%',
			category: 'item_category:medical',
			base_unit: 'bottle',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '24' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'bottle',
				storage_type: 'DRY',
				shelf_life_days: 1095
			}
		},
		{
			name: 'ผงเกลือแร่ ORS',
			category: 'item_category:medical',
			base_unit: 'sachet',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '50' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'sachet',
				storage_type: 'DRY',
				shelf_life_days: 730
			}
		},
		{
			name: 'ผ้าอ้อมผู้ใหญ่ ไซส์ L',
			category: 'item_category:special_care',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [
					{ uom_name: 'pack', multiplier: '10' },
					{ uom_name: 'box', multiplier: '80' }
				],
				default_inventory_uom: 'box',
				default_issue_uom: 'piece',
				storage_type: 'DRY',
				shelf_life_days: 1095,
				age_group: 'ELDERLY'
			}
		},
		{
			name: 'ผ้าอ้อมเด็ก ไซส์ M',
			category: 'item_category:special_care',
			base_unit: 'piece',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [
					{ uom_name: 'pack', multiplier: '20' },
					{ uom_name: 'box', multiplier: '120' }
				],
				default_inventory_uom: 'box',
				default_issue_uom: 'piece',
				storage_type: 'DRY',
				shelf_life_days: 1095,
				age_group: 'CHILD'
			}
		},
		{
			name: 'นมผงสำหรับทารก',
			category: 'item_category:special_care',
			base_unit: 'can',
			type_class: 'CONSUMABLE',
			extra: {
				conversions: [{ uom_name: 'box', multiplier: '12' }],
				default_inventory_uom: 'box',
				default_issue_uom: 'can',
				storage_type: 'DRY',
				shelf_life_days: 365,
				age_group: 'INFANT'
			}
		},
		{
			name: 'เสื้อกั๊กสะท้อนแสง',
			category: 'item_category:volunteer_ppe',
			base_unit: 'piece',
			type_class: 'EQUIPMENT',
			extra: { returnable: true, asset_status: 'READY' }
		},
		{
			name: 'รองเท้าบูทยางกันน้ำ',
			category: 'item_category:volunteer_ppe',
			base_unit: 'pair',
			type_class: 'EQUIPMENT',
			extra: { returnable: true, asset_status: 'READY' }
		},
		{
			name: 'ถุงมือ',
			category: 'item_category:volunteer_ppe',
			base_unit: 'pair',
			type_class: 'EQUIPMENT',
			extra: { returnable: true, asset_status: 'READY' }
		},
		{
			name: 'ข้าวกล่องทั่วไป',
			category: 'item_category:ready_meal',
			base_unit: 'box',
			type_class: 'CONSUMABLE',
			extra: { storage_type: 'DRY', shelf_life_days: 1, distribution_type: 'recurring' }
		},
		{
			name: 'ข้าวกล่องฮาลาล',
			category: 'item_category:ready_meal',
			base_unit: 'box',
			type_class: 'CONSUMABLE',
			extra: {
				storage_type: 'DRY',
				shelf_life_days: 1,
				distribution_type: 'recurring',
				dietary: ['HALAL']
			}
		},
		{
			name: 'ผ้าห่มกันหนาว',
			category: 'item_category:bedding',
			base_unit: 'cloth',
			type_class: 'DURABLE',
			extra: {
				conversions: [{ uom_name: 'bundle', multiplier: '10' }],
				default_inventory_uom: 'bundle',
				default_issue_uom: 'cloth',
				returnable: true,
				qty_per_person: 1,
				distribution_type: 'one_time'
			}
		},
		{
			name: 'เสื่อปูนอน',
			category: 'item_category:bedding',
			base_unit: 'cloth',
			type_class: 'DURABLE',
			extra: {
				conversions: [{ uom_name: 'bundle', multiplier: '10' }],
				default_inventory_uom: 'bundle',
				default_issue_uom: 'cloth',
				returnable: true,
				qty_per_person: 1,
				distribution_type: 'one_time'
			}
		},
		{
			name: 'เต็นท์ครอบครัว',
			category: 'item_category:bedding',
			base_unit: 'piece',
			type_class: 'DURABLE',
			extra: {
				default_inventory_uom: 'piece',
				default_issue_uom: 'piece',
				returnable: true,
				qty_per_person: 1,
				distribution_type: 'one_time'
			}
		},
		{
			name: 'มุ้ง',
			category: 'item_category:bedding',
			base_unit: 'cloth',
			type_class: 'DURABLE',
			extra: {
				default_inventory_uom: 'cloth',
				default_issue_uom: 'cloth',
				returnable: true,
				qty_per_person: 1,
				distribution_type: 'one_time'
			}
		},
		{
			name: 'ถังแก๊สหุงต้ม LPG 15 กก.',
			category: 'item_category:fuel_energy',
			base_unit: 'cylinder',
			type_class: 'CONSUMABLE',
			extra: {
				fuel_type: 'LPG',
				capacity_kg: '15',
				burn_rate_kg_per_hour: '0.35',
				time_multiplier: '1'
			}
		},
		{
			name: 'ถุงยังชีพธารน้ำใจ',
			category: 'item_category:kits',
			base_unit: 'set',
			type_class: 'CONSUMABLE',
			extra: {
				default_inventory_uom: 'set',
				default_issue_uom: 'set',
				storage_type: 'DRY',
				shelf_life_days: 180,
				distribution_type: 'one_time'
			}
		}
	];

	const itemMasterIdByName = new Map<string, string>();
	const isUlidMasterId = (id?: string) =>
		Boolean(id && /^item_master:[0-9A-HJKMNP-TV-Z]{26}$/.test(id));
	const legacyItemMasterDocsToDelete: Array<{ _id: string; _rev: string }> = [];

	/** Canonical semantic UOM corrections: piece → egg/cloth (1:1 count; safe to overwrite). */
	const FORCE_BASE_UNIT_FROM_PIECE: ReadonlyMap<string, 'egg' | 'cloth'> = new Map([
		['ไข่ไก่', 'egg'],
		['ผ้าห่มกันหนาว', 'cloth'],
		['เสื่อปูนอน', 'cloth'],
		['มุ้ง', 'cloth']
	]);

	const itemMasters = itemMastersDef.map((def) => {
		const existing = existingItemMastersByName.get(def.name);
		let id: string;
		let rev: string | undefined;

		if (existing && isUlidMasterId(existing._id)) {
			id = existing._id;
			rev = existing._rev;
		} else {
			id = `item_master:${ulid()}`;
			if (existing && existing._rev) {
				legacyItemMasterDocsToDelete.push({ _id: existing._id, _rev: existing._rev });
			}
		}

		itemMasterIdByName.set(def.name, id);
		const isStockItem = def.type_class !== 'EQUIPMENT';
		const configuredInventoryUom =
			typeof def.extra?.default_inventory_uom === 'string'
				? def.extra.default_inventory_uom
				: def.base_unit;
		const configuredIssueUom =
			typeof def.extra?.default_issue_uom === 'string'
				? def.extra.default_issue_uom
				: def.base_unit;
		const forcedBaseUnit = FORCE_BASE_UNIT_FROM_PIECE.get(def.name);
		const existingBaseNormalized =
			normalizeKnownSeedUnitCode(existing?.base_unit, existingUnitCodes) ??
			normalizeLegacyBaseUnit(existing?.base_unit);
		const shouldForceBaseUnit =
			forcedBaseUnit !== undefined &&
			def.base_unit === forcedBaseUnit &&
			(existingBaseNormalized === 'piece' || existingBaseNormalized === undefined);
		const existingBaseUnit = shouldForceBaseUnit ? undefined : existingBaseNormalized;
		const existingInventoryUom =
			normalizeKnownSeedUnitCode(existing?.default_inventory_uom, existingUnitCodes) ??
			configuredInventoryUom;
		const existingIssueNormalized = normalizeKnownSeedUnitCode(
			existing?.default_issue_uom,
			existingUnitCodes
		);
		const existingIssueUom =
			shouldForceBaseUnit &&
			(existingIssueNormalized === 'piece' || existingIssueNormalized === undefined)
				? configuredIssueUom
				: (existingIssueNormalized ?? configuredIssueUom);
		const conversions = resolveItemMasterConversions(
			existing?.conversions,
			def.extra?.conversions,
			existingUnitCodes
		);
		const preservedEquipmentUoms = !isStockItem
			? {
					...(normalizeKnownSeedUnitCode(existing?.default_inventory_uom, existingUnitCodes)
						? {
								default_inventory_uom: normalizeKnownSeedUnitCode(
									existing?.default_inventory_uom,
									existingUnitCodes
								)
							}
						: {}),
					...(normalizeKnownSeedUnitCode(existing?.default_issue_uom, existingUnitCodes)
						? {
								default_issue_uom: normalizeKnownSeedUnitCode(
									existing?.default_issue_uom,
									existingUnitCodes
								)
							}
						: {})
				}
			: {};
		const itemMasterDoc = catalogDoc(
			id,
			'item_master',
			{
				name: def.name,
				category: def.category,
				base_unit: existingBaseUnit ?? def.base_unit,
				type_class: def.type_class,
				...itemMasterBase,
				...(def.extra ?? {}),
				conversions,
				...(isStockItem
					? {
							default_inventory_uom: existingInventoryUom,
							default_issue_uom: existingIssueUom
						}
					: {}),
				...preservedEquipmentUoms,
				...(rev ? { _rev: rev } : {})
			},
			4
		);
		assertItemMasterSeedUomCodes(itemMasterDoc, existingUnitCodes);
		return itemMasterDoc;
	});

	// Source: อาหาร.md (per-plate amounts). Recipe quantities are in the item's stock unit
	// (meal-calc ignores `uom`): g/ml items use the sheet values; kg items (rice, chicken, sugar,
	// salt) are converted from g; oil/fish sauce assume a 1 L bottle (15 ml = 0.015 bottle).
	// Assumptions (not in the sheet): canned fish 100 g/can; ข้าวไก่ผัดขิง yields 3 plates and
	// ข้าวผัดคะน้าปลากระป๋อง 2 (sheet amounts are multi-serving); other recipes are per 1 plate.
	// Water/broth are omitted (not stocked); "หมู/ไก่" and "สะโพก/อกไก่" map to เนื้อไก่สด.
	const recipesDef = [
		{
			label: 'ข้าวกะเพราไก่สับ',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'เนื้อไก่สด', quantity: '0.15', uom: 'kg' },
				{ name: 'กระเทียม', quantity: '15', uom: 'g' },
				{ name: 'พริก', quantity: '3', uom: 'piece' },
				{ name: 'กะเพรา', quantity: '20', uom: 'g' },
				{ name: 'ซีอิ๊วขาว', quantity: '7.5', uom: 'ml' },
				{ name: 'ซอสปรุงรส', quantity: '7.5', uom: 'ml' },
				{ name: 'ซอสหอยนางรม', quantity: '18.75', uom: 'ml' },
				{ name: 'น้ำตาลทราย', quantity: '0.0075', uom: 'kg' },
				{ name: 'ซีอิ๊วดำ', quantity: '0.15', uom: 'ml' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวไก่ผัดกระเทียม',
			ingredients: [
				{ name: 'เนื้อไก่สด', quantity: '0.15', uom: 'kg' },
				{ name: 'กระเทียม', quantity: '35', uom: 'g' },
				{ name: 'พริกไทยดำ', quantity: '10', uom: 'piece' },
				{ name: 'ซีอิ๊วขาว', quantity: '10', uom: 'ml' },
				{ name: 'ซอสหอยนางรม', quantity: '7.5', uom: 'ml' },
				{ name: 'น้ำตาลทราย', quantity: '0.004', uom: 'kg' },
				{ name: 'ผงปรุงรส', quantity: '2.5', uom: 'g' }
			]
		},
		{
			label: 'ข้าวไข่เจียว',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ไข่ไก่', quantity: '2', uom: 'egg' },
				{ name: 'ซีอิ๊วขาว', quantity: '5', uom: 'ml' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวไข่พะโล้ไก่',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ไข่ไก่', quantity: '2', uom: 'egg' },
				{ name: 'เนื้อไก่สด', quantity: '0.2', uom: 'kg' },
				{ name: 'ซีอิ๊วดำ', quantity: '5', uom: 'ml' },
				{ name: 'ซีอิ๊วขาว', quantity: '5', uom: 'ml' },
				{ name: 'น้ำตาลปิ๊บ', quantity: '4', uom: 'g' },
				{ name: 'ผงพะโล้', quantity: '1.25', uom: 'g' },
				{ name: 'กระเทียม', quantity: '10', uom: 'g' }
			]
		},
		{
			label: 'ข้าวต้มไก่สับ',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'เนื้อไก่สด', quantity: '0.08', uom: 'kg' },
				{ name: 'ซีอิ๊วขาว', quantity: '10', uom: 'ml' }
			]
		},
		{
			label: 'ข้าวปลากระป๋องทรงเครื่อง',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ปลากระป๋อง', quantity: '0.8', uom: 'can' },
				{ name: 'หอมแดง', quantity: '2', uom: 'piece' },
				{ name: 'ตะไคร้', quantity: '10', uom: 'g' },
				{ name: 'ใบมะกรูด', quantity: '2', uom: 'piece' },
				{ name: 'พริก', quantity: '2', uom: 'piece' },
				{ name: 'มะนาว', quantity: '0.5', uom: 'fruit' }
			]
		},
		{
			label: 'ข้าวไก่ผัดขิง',
			portions: '3',
			ingredients: [
				{ name: 'เนื้อไก่สด', quantity: '0.5', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.045', uom: 'bottle' },
				{ name: 'กระเทียม', quantity: '30', uom: 'g' },
				{ name: 'ขิง', quantity: '30', uom: 'g' },
				{ name: 'หอมใหญ่', quantity: '50', uom: 'g' },
				{ name: 'เต้าเจี้ยว', quantity: '45', uom: 'ml' },
				{ name: 'น้ำตาลทราย', quantity: '0.015', uom: 'kg' },
				{ name: 'ซีอิ๊วขาว', quantity: '30', uom: 'ml' },
				{ name: 'เห็ดหูหนู', quantity: '25', uom: 'g' },
				{ name: 'พริกชี้ฟ้าแดง', quantity: '15', uom: 'g' },
				{ name: 'ต้นหอม', quantity: '10', uom: 'g' }
			]
		},
		{
			label: 'ข้าวไข่ดาว',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ไข่ไก่', quantity: '2', uom: 'egg' },
				{ name: 'น้ำมันพืช', quantity: '0.03', uom: 'bottle' },
				{ name: 'ซีอิ๊วขาว', quantity: '5', uom: 'ml' }
			]
		},
		{
			label: 'ข้าวผัดคะน้าปลากระป๋อง',
			portions: '2',
			ingredients: [
				{ name: 'คะน้า', quantity: '250', uom: 'g' },
				{ name: 'ปลากระป๋อง', quantity: '1', uom: 'can' },
				{ name: 'กระเทียม', quantity: '25', uom: 'g' },
				{ name: 'พริก', quantity: '4', uom: 'piece' },
				{ name: 'ซอสหอยนางรม', quantity: '30', uom: 'ml' },
				{ name: 'น้ำปลา', quantity: '0.015', uom: 'bottle' },
				{ name: 'น้ำตาลทราย', quantity: '0.0075', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวคั่วกลิ้งไก่',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'เนื้อไก่สด', quantity: '0.09', uom: 'kg' },
				{ name: 'พริกแกงคั่วกลิ้ง', quantity: '15', uom: 'g' },
				{ name: 'น้ำปลา', quantity: '0.005', uom: 'bottle' },
				{ name: 'น้ำตาลทราย', quantity: '0.0025', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวปลากระป๋องผัดไข่',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ปลากระป๋อง', quantity: '1', uom: 'can' },
				{ name: 'ไข่ไก่', quantity: '1', uom: 'egg' },
				{ name: 'กระเทียม', quantity: '15', uom: 'g' },
				{ name: 'หอมแดง', quantity: '2', uom: 'piece' },
				{ name: 'พริก', quantity: '3', uom: 'piece' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'มาม่าผัดไข่',
			ingredients: [
				{ name: 'มาม่ากึ่งสำเร็จรูป', quantity: '1', uom: 'sachet' },
				{ name: 'ไข่ไก่', quantity: '1', uom: 'egg' },
				{ name: 'กะหล่ำปลี', quantity: '40', uom: 'g' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'วุ้นเส้นผัดซีอิ๊ว',
			ingredients: [
				{ name: 'วุ้นเส้นแห้ง', quantity: '40', uom: 'g' },
				{ name: 'ไข่ไก่', quantity: '1', uom: 'egg' },
				{ name: 'เนื้อไก่สด', quantity: '0.05', uom: 'kg' },
				{ name: 'กะหล่ำปลี', quantity: '40', uom: 'g' },
				{ name: 'ซีอิ๊วขาว', quantity: '15', uom: 'ml' },
				{ name: 'ซีอิ๊วดำ', quantity: '2.5', uom: 'ml' },
				{ name: 'น้ำตาลทราย', quantity: '0.0025', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวผัดกระหล่ำปลีน้ำปลา',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'กะหล่ำปลี', quantity: '120', uom: 'g' },
				{ name: 'น้ำปลา', quantity: '0.01', uom: 'bottle' },
				{ name: 'กระเทียม', quantity: '15', uom: 'g' },
				{ name: 'พริก', quantity: '2', uom: 'piece' },
				{ name: 'เกลือ', quantity: '0.005', uom: 'kg' },
				{ name: 'น้ำตาลทราย', quantity: '0.005', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวหมูผัดพริกเกลือ',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'หมูสามชั้น', quantity: '90', uom: 'g' },
				{ name: 'กระเทียม', quantity: '15', uom: 'g' },
				{ name: 'พริก', quantity: '3', uom: 'piece' },
				{ name: 'เกลือ', quantity: '0.0025', uom: 'kg' },
				{ name: 'ผงปรุงรส', quantity: '5', uom: 'g' },
				{ name: 'น้ำตาลทราย', quantity: '0.005', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวไก่ทอด',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'เนื้อไก่สด', quantity: '0.12', uom: 'kg' },
				{ name: 'น้ำปลา', quantity: '0.015', uom: 'bottle' },
				{ name: 'น้ำตาลทราย', quantity: '0.0025', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.06', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวหมูทอด',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'หมูสันคอ', quantity: '90', uom: 'g' },
				{ name: 'พริกไทย', quantity: '5', uom: 'g' },
				{ name: 'รากผักชี', quantity: '1', uom: 'piece' },
				{ name: 'ซีอิ๊วขาว', quantity: '5', uom: 'ml' },
				{ name: 'น้ำตาลทราย', quantity: '0.0025', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.06', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวไข่ลูกเขย',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ไข่ไก่', quantity: '2', uom: 'egg' },
				{ name: 'น้ำมะขามเปียก', quantity: '15', uom: 'ml' },
				{ name: 'น้ำตาลปิ๊บ', quantity: '15', uom: 'g' },
				{ name: 'น้ำปลา', quantity: '0.01', uom: 'bottle' },
				{ name: 'หอมเจียว', quantity: '5', uom: 'g' },
				{ name: 'พริกแห้งทอด', quantity: '1', uom: 'g' },
				{ name: 'น้ำมันพืช', quantity: '0.06', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวผัดผักรวม',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'ผักรวม', quantity: '0.12', uom: 'kg' },
				{ name: 'เนื้อไก่สด', quantity: '0.04', uom: 'kg' },
				{ name: 'ซอสหอยนางรม', quantity: '15', uom: 'ml' },
				{ name: 'น้ำปลา', quantity: '0.005', uom: 'bottle' },
				{ name: 'น้ำตาลทราย', quantity: '0.0025', uom: 'kg' },
				{ name: 'กระเทียม', quantity: '10', uom: 'g' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		},
		{
			label: 'ข้าวผัดฟักทอง',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.15', uom: 'kg' },
				{ name: 'ฟักทอง', quantity: '200', uom: 'g' },
				{ name: 'ไข่ไก่', quantity: '1', uom: 'egg' },
				{ name: 'กระเทียม', quantity: '15', uom: 'g' },
				{ name: 'ซีอิ๊วขาว', quantity: '15', uom: 'ml' },
				{ name: 'พริกไทย', quantity: '15', uom: 'g' },
				{ name: 'ใบโหระพา', quantity: '10', uom: 'piece' },
				{ name: 'น้ำมันพืช', quantity: '0.005', uom: 'bottle' }
			]
		}
	];

	const isUlidRecipeId = (id?: string) => Boolean(id && /^recipe:[0-9A-HJKMNP-TV-Z]{26}$/.test(id));
	const legacyRecipeDocsToDelete: Array<{ _id: string; _rev: string }> = [];

	const recipes = recipesDef.map((r) => {
		const existing = existingRecipesByLabel.get(r.label);
		let id: string;
		let rev: string | undefined;

		if (existing && isUlidRecipeId(existing._id)) {
			id = existing._id;
			rev = existing._rev;
		} else {
			id = `recipe:${ulid()}`;
			if (existing && existing._rev) {
				legacyRecipeDocsToDelete.push({ _id: existing._id, _rev: existing._rev });
			}
		}

		return catalogDoc(
			id,
			'recipe',
			{
				label: r.label,
				standard_portions: 'portions' in r ? r.portions : '1',
				standard_duration_hours: '1',
				ingredients: r.ingredients.map((ing) => ({
					item_master_id: itemMasterIdByName.get(ing.name) ?? `item_master:${ing.name}`,
					quantity: ing.quantity,
					uom: ing.uom
				})),
				...(rev ? { _rev: rev } : {})
			},
			4
		);
	});

	const uomCount = await seedCatalogUnitOfMeasures();

	for (const legacy of [
		...legacyCategoryDocsToDelete,
		...legacyItemMasterDocsToDelete,
		...legacyRecipeDocsToDelete
	]) {
		await couchReq(
			'DELETE',
			`/catalog/${encodeURIComponent(legacy._id)}?rev=${encodeURIComponent(legacy._rev)}`
		);
	}

	for (const doc of [...itemCategories, ...itemMasters, ...recipes]) await putDoc('catalog', doc);
	console.log(
		`  ✓ catalog: ${uomCount} units of measure, ${itemCategories.length} categories, ${itemMasters.length} item masters, ${recipes.length} recipes`
	);

	await deployCatalogMangoIndexes('catalog');
	return itemMasterIdByName;
}

export async function seedCatalogSopRatios(): Promise<void> {
	await ensureDb('catalog');

	const { status: findStatus, data: findData } = await couchReq('POST', '/catalog/_find', {
		selector: { type: 'sop_profile' },
		limit: 1
	});
	if (findStatus !== 200) {
		throw new Error(
			`seedCatalogSopRatios: unable to inspect existing profiles (HTTP ${findStatus})`
		);
	}
	const existingProfiles = (findData as { docs?: unknown[] }).docs ?? [];
	if (existingProfiles.length > 0) {
		console.log('  ✓ catalog: SOP Profiles already exist, skipping seed');
		return;
	}

	const deterministicId = 'master_sphere_baseline';
	const fullDocId = `sop_profile:${deterministicId}`;
	const { status, data } = await couchReq('GET', `/catalog/${encodeURIComponent(fullDocId)}`);

	let existingRev: string | undefined;
	if (status === 200) {
		const doc = data as { _rev?: string; schema_v?: number };
		if (doc.schema_v === SOP_MASTER_SCHEMA_VERSION && sopMasterSchema.safeParse(data).success) {
			console.log('  ✓ catalog: SOP Ratio "Sphere Baseline" already exists, skipping');
			return;
		}
		existingRev = doc._rev;
		console.log(
			`  ⚠ catalog: SOP Ratio "Sphere Baseline" has stale schema_v (${doc.schema_v ?? 'missing'}), preparing upgrade...`
		);
	} else if (status !== 404) {
		throw new Error(`seedCatalogSopRatios: unexpected status ${status} checking ${fullDocId}`);
	}

	const { profile, audit } = createInitialProfile('sop_profile', 'Sphere Baseline', validRatios, {
		createdBy: 'seed'
	});

	profile._id = fullDocId;
	if (existingRev) profile._rev = existingRev;
	audit.target_id = fullDocId;
	audit._id = `audit:seed_sphere_baseline`;

	const pointerDoc = {
		_id: 'sop_profile_active:global',
		type: 'sop_profile_active',
		schema_v: 1,
		active_profile_id: fullDocId,
		active_slug: profile.slug,
		active_version: profile.version,
		updated_at: new Date().toISOString(),
		updated_by: 'seed'
	};

	await bulkDocs('catalog', [profile, audit, pointerDoc]);
	console.log('  ✓ catalog: SOP Ratio "Sphere Baseline" seeded (upgraded if stale)');
}

export async function seedCatalogFoodSphereParameters(
	itemMasterIdByName?: Map<string, string>
): Promise<void> {
	await ensureDb('catalog');

	const idByName = itemMasterIdByName ?? new Map<string, string>();
	const { status, data } = await couchReq('GET', '/catalog/_all_docs?include_docs=true');
	const existingDocsById = new Map<string, { _rev?: string }>();
	let legacyRequirementGroupFound = false;

	if (status === 200 && data && typeof data === 'object' && 'rows' in data) {
		for (const row of (
			data as {
				rows: Array<{
					id: string;
					doc?: { _id: string; _rev?: string; type?: string; name?: string };
				}>;
			}
		).rows) {
			if (row.doc?.type === 'requirement_group') legacyRequirementGroupFound = true;
			if (row.doc?._id && row.doc?._rev) {
				existingDocsById.set(row.doc._id, { _rev: row.doc._rev });
			}
			if (
				!itemMasterIdByName &&
				row.doc?.type === 'item_master' &&
				row.doc.name &&
				row.doc._id &&
				!idByName.has(row.doc.name)
			) {
				idByName.set(row.doc.name, row.doc._id);
			}
		}
	}

	const resolveItemMasterId = (name: string, fallback: string): string => {
		const resolved = idByName.get(name);
		if (!resolved) {
			console.warn(
				`  ⚠ seedCatalogFoodSphereParameters: item_master "${name}" not found in catalog; falling back to "${fallback}"`
			);
			return fallback;
		}
		return resolved;
	};

	const itemNameToId: Record<string, string> = {
		ข้าวสาร: resolveItemMasterId('ข้าวสาร', 'item_master:rice'),
		ไข่ไก่: resolveItemMasterId('ไข่ไก่', 'item_master:egg'),
		ปลากระป๋อง: resolveItemMasterId('ปลากระป๋อง', 'item_master:canned-fish'),
		เนื้อไก่สด: resolveItemMasterId('เนื้อไก่สด', 'item_master:chicken'),
		หมูสามชั้น: resolveItemMasterId('หมูสามชั้น', 'item_master:pork-belly'),
		หมูสันคอ: resolveItemMasterId('หมูสันคอ', 'item_master:pork-neck'),
		น้ำมันพืช: resolveItemMasterId('น้ำมันพืช', 'item_master:oil'),
		'น้ำดื่ม 600 มล.': resolveItemMasterId('น้ำดื่ม 600 มล.', 'item_master:water-600ml'),
		'น้ำดื่มถัง 5 ลิตร': resolveItemMasterId('น้ำดื่มถัง 5 ลิตร', 'item_master:water-5l')
	};

	const requirementGroups = DEFAULT_REQUIREMENT_GROUPS.map((rg) => {
		const itemMaps = rg.item_maps?.map((m) => {
			let resolvedId = m.item_id;
			if (m.item_id === 'item_master:rice' && itemNameToId['ข้าวสาร'])
				resolvedId = itemNameToId['ข้าวสาร'];
			else if (m.item_id === 'item_master:egg' && itemNameToId['ไข่ไก่'])
				resolvedId = itemNameToId['ไข่ไก่'];
			else if (m.item_id === 'item_master:canned-fish' && itemNameToId['ปลากระป๋อง'])
				resolvedId = itemNameToId['ปลากระป๋อง'];
			else if (m.item_id === 'item_master:chicken' && itemNameToId['เนื้อไก่สด'])
				resolvedId = itemNameToId['เนื้อไก่สด'];
			else if (m.item_id === 'item_master:pork-belly' && itemNameToId['หมูสามชั้น'])
				resolvedId = itemNameToId['หมูสามชั้น'];
			else if (m.item_id === 'item_master:pork-neck' && itemNameToId['หมูสันคอ'])
				resolvedId = itemNameToId['หมูสันคอ'];
			else if (m.item_id === 'item_master:oil' && itemNameToId['น้ำมันพืช'])
				resolvedId = itemNameToId['น้ำมันพืช'];
			else if (m.item_id === 'item_master:water-600ml' && itemNameToId['น้ำดื่ม 600 มล.'])
				resolvedId = itemNameToId['น้ำดื่ม 600 มล.'];
			else if (m.item_id === 'item_master:water-5l' && itemNameToId['น้ำดื่มถัง 5 ลิตร'])
				resolvedId = itemNameToId['น้ำดื่มถัง 5 ลิตร'];
			return { ...m, item_id: resolvedId };
		});
		return { ...rg, item_maps: itemMaps };
	});

	if (!legacyRequirementGroupFound) {
		await ensureDb('central_ops');
		const configPath = '/central_ops/requirement_group_configuration%3Acentral';
		const current = await couchReq('GET', configPath);
		if (current.status === 404) {
			const databases = await couchReq('GET', '/_all_dbs');
			if (databases.status !== 200 || !Array.isArray(databases.data))
				throw new Error('Cannot verify shelter databases before seeding');
			if (
				databases.data.some(
					(name) =>
						typeof name === 'string' &&
						name.startsWith('shelter_') &&
						name !== 'shelter_import_audit'
				)
			)
				throw new Error('Shelter databases exist; migrate requirement groups before seeding');
			await putDoc('central_ops', {
				_id: 'requirement_group_configuration:central',
				type: 'requirement_group_configuration',
				schema_v: 1,
				baseline: requirementGroups,
				overrides: {}
			});
		} else if (current.status !== 200) {
			throw new Error(`Cannot read central requirement group configuration (${current.status})`);
		}
	}
	for (const doc of DEFAULT_FOOD_SPHERE_STANDARDS) {
		const existing = existingDocsById.get(doc._id);
		await putDoc('catalog', { ...doc, ...(existing?._rev ? { _rev: existing._rev } : {}) });
	}
	for (const doc of DEFAULT_REPLENISHMENT_POLICIES) {
		const existing = existingDocsById.get(doc._id);
		await putDoc('catalog', { ...doc, ...(existing?._rev ? { _rev: existing._rev } : {}) });
	}

	console.log(
		`  ✓ central: ${legacyRequirementGroupFound ? 'legacy requirement groups retained for migration' : `${requirementGroups.length} baseline requirement groups`}, ` +
			`${DEFAULT_FOOD_SPHERE_STANDARDS.length} food sphere standards, ` +
			`${DEFAULT_REPLENISHMENT_POLICIES.length} replenishment policies seeded`
	);
}

/** Full master/platform layer (no shelters, people, or test users). */
export async function runMasterSeed(): Promise<MasterLookup> {
	const master = await seedMasterData();
	await seedAppConfig();
	await seedPublicPortalConfig();
	const itemMasterIdByName = await seedCatalog();
	await seedCatalogSopRatios();
	await seedCatalogFoodSphereParameters(itemMasterIdByName);
	return master;
}
