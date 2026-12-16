/**
 * CouchDB `_design/app` for the `registry` database.
 *
 * `registry` holds `shelter:{ulid}` masters, so a shelter cannot be fetched by
 * its human code without a view — `findMasterByCode()` used to scan the whole
 * database on every call. The public booking BFF (CR-070/T-71) needs that
 * lookup on the write path to reject unknown and closed shelters, so the scan
 * is replaced by this view.
 *
 * Deliberately free of `$env` / `@sveltejs/kit` so the maintenance scripts under
 * `frontend/scripts/` (plain `tsx`) can deploy it too. Keep it that way.
 */

import { AUDIT_VDU_FUNCTION, AUDIT_VIEWS } from '$lib/features/shared/server';

export const REGISTRY_DB = 'registry';
export const REGISTRY_DESIGN_ID = '_design/app';

/**
 * Bump when a view or the registry write policy changes so deployers can tell a
 * stale design doc from a current one without diffing every function body.
 */
export const REGISTRY_DESIGN_VERSION = 11;

export interface RegistryDesignDoc {
	_id: string;
	version: number;
	language: 'javascript';
	views: Record<string, { map: string }>;
	validate_doc_update: string;
}

/**
 * Registry is readable by scoped staff, but all registry writes are central
 * administration operations. In particular, import jobs/items/locks/counters
 * must not be forgeable through a browser-authenticated CouchDB session.
 */
export function buildRegistryValidateDocUpdate(): string {
	return `function (newDoc, oldDoc, userCtx) {
  // #1298 FR-7: per-shelter edge replication accounts (role repl:<CODE>) read registry, never write.
  for (var replIndex = 0; replIndex < userCtx.roles.length; replIndex++) {
    if (userCtx.roles[replIndex].indexOf('repl:') === 0) {
      throw({ forbidden: 'Replication accounts cannot write registry documents' });
    }
  }
  var isAdmin =
    userCtx.roles.indexOf('_admin') !== -1 || userCtx.roles.indexOf('system_admin') !== -1;
  if (!isAdmin) {
    throw({ forbidden: 'Only system administrators can write registry documents' });
  }
  // #1693: audit entries that belong to no shelter. Append-only for everyone, the BFF included.
  ${AUDIT_VDU_FUNCTION}
  if (oldDoc && !oldDoc._deleted && oldDoc.type === 'audit') {
    throw({ forbidden: 'audit entries are append-only' });
  }
  if (newDoc.type === 'audit' && !newDoc._deleted) {
    assertAuditEntry(newDoc, userCtx.name, userCtx.roles.indexOf('_admin') !== -1);
  }
  if (newDoc.type === 'kiosk_banner' && !newDoc._deleted) {
    if (
      newDoc.schema_v !== 1 &&
      newDoc.schema_v !== 2 &&
      newDoc.schema_v !== 3 &&
      newDoc.schema_v !== 4
    ) {
      throw({ forbidden: 'kiosk_banner schema_v must be 1, 2, 3 or 4' });
    }
    if (
      newDoc.schema_v >= 2 &&
      (typeof newDoc.group_id !== 'string' || newDoc.group_id.indexOf('kiosk_banner_group:') !== 0)
    ) {
      throw({ forbidden: 'kiosk_banner group_id must be a kiosk_banner_group id' });
    }
    if (typeof newDoc.shelter_code !== 'string' || newDoc.shelter_code.length === 0) {
      throw({ forbidden: 'kiosk_banner shelter_code must be a non-empty string' });
    }
    if (
      typeof newDoc.title !== 'string' ||
      newDoc.title.trim().length === 0 ||
      newDoc.title.length > 120
    ) {
      throw({ forbidden: 'kiosk_banner title must be 1-120 characters' });
    }
    if (newDoc.caption !== undefined && newDoc.caption !== null) {
      if (typeof newDoc.caption !== 'string' || newDoc.caption.length > 200) {
        throw({ forbidden: 'kiosk_banner caption must be a string up to 200 characters' });
      }
    }
    var isInt = function (n) {
      return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
    };
    if (!isInt(newDoc.order) || newDoc.order < 1) {
      throw({ forbidden: 'kiosk_banner order must be an integer >= 1' });
    }
    if (!isInt(newDoc.duration_sec) || newDoc.duration_sec < 3 || newDoc.duration_sec > 60) {
      throw({ forbidden: 'kiosk_banner duration_sec must be an integer from 3 to 60' });
    }
    if (newDoc.status !== 'active' && newDoc.status !== 'inactive') {
      throw({ forbidden: 'kiosk_banner status must be active or inactive' });
    }
    if (
      newDoc.screen_type !== undefined &&
      newDoc.screen_type !== 'compact' &&
      newDoc.screen_type !== 'portrait' &&
      newDoc.screen_type !== 'tv'
    ) {
      throw({ forbidden: 'kiosk_banner screen_type must be compact, portrait or tv' });
    }
    if (newDoc.screen_type === 'tv' && newDoc.schema_v < 3) {
      throw({ forbidden: 'kiosk_banner screen_type tv requires schema_v 3 or 4' });
    }
    if (newDoc.template !== undefined) {
      if (newDoc.schema_v !== 4) {
        throw({ forbidden: 'kiosk_banner template requires schema_v 4' });
      }
      var tpl = newDoc.template;
      if (typeof tpl !== 'object' || tpl === null || Object.prototype.toString.call(tpl) === '[object Array]') {
        throw({ forbidden: 'kiosk_banner template must be an object' });
      }
      var tplKeys = ['heading', 'body', 'align', 'bg_color', 'text_color', 'image'];
      for (var tplKey in tpl) {
        if (Object.prototype.hasOwnProperty.call(tpl, tplKey) && tplKeys.indexOf(tplKey) === -1) {
          throw({ forbidden: 'kiosk_banner template has an unknown key: ' + tplKey });
        }
      }
      for (var tplIndex = 0; tplIndex < tplKeys.length; tplIndex++) {
        if (tpl[tplKeys[tplIndex]] === undefined) {
          throw({ forbidden: 'kiosk_banner template is missing ' + tplKeys[tplIndex] });
        }
      }
      if (
        typeof tpl.heading !== 'string' ||
        typeof tpl.body !== 'string' ||
        tpl.heading.length > 120 ||
        tpl.body.length > 600 ||
        (tpl.heading.trim().length === 0 && tpl.body.trim().length === 0)
      ) {
        throw({ forbidden: 'kiosk_banner template heading/body must be strings (heading up to 120, body up to 600 characters, not both blank)' });
      }
      if (tpl.align !== 'left' && tpl.align !== 'center' && tpl.align !== 'right') {
        throw({ forbidden: 'kiosk_banner template align must be left, center or right' });
      }
      var hexColor = /^#[0-9a-f]{6}$/;
      if (
        typeof tpl.bg_color !== 'string' ||
        !hexColor.test(tpl.bg_color) ||
        typeof tpl.text_color !== 'string' ||
        !hexColor.test(tpl.text_color)
      ) {
        throw({ forbidden: 'kiosk_banner template bg_color and text_color must be #rrggbb' });
      }
      if (tpl.image !== null && tpl.image !== 'template_image') {
        throw({ forbidden: 'kiosk_banner template image must be null or template_image' });
      }
    }
    var startMs = typeof newDoc.start_at === 'string' ? Date.parse(newDoc.start_at) : NaN;
    var endMs = typeof newDoc.end_at === 'string' ? Date.parse(newDoc.end_at) : NaN;
    if (isNaN(startMs) || isNaN(endMs)) {
      throw({ forbidden: 'kiosk_banner start_at and end_at must be parseable dates' });
    }
    if (endMs <= startMs) {
      throw({ forbidden: 'kiosk_banner end_at must be after start_at' });
    }
  }
  if (newDoc.type === 'kiosk_banner_group' && !newDoc._deleted) {
    if (newDoc.schema_v !== 1 && newDoc.schema_v !== 2) {
      throw({ forbidden: 'kiosk_banner_group schema_v must be 1 or 2' });
    }
    if (newDoc.schema_v === 2) {
      var tvCode = newDoc.tv_code;
      if (typeof tvCode !== 'string' || tvCode.length !== 6) {
        throw({ forbidden: 'kiosk_banner_group tv_code must be exactly six digits' });
      }
      for (var d = 0; d < tvCode.length; d++) {
        if (tvCode.charAt(d) < '0' || tvCode.charAt(d) > '9') {
          throw({ forbidden: 'kiosk_banner_group tv_code must be exactly six digits' });
        }
      }
    }
    if (typeof newDoc._id !== 'string' || newDoc._id.indexOf('kiosk_banner_group:') !== 0) {
      throw({ forbidden: 'kiosk_banner_group _id must start with kiosk_banner_group:' });
    }
    if (typeof newDoc.shelter_code !== 'string' || newDoc.shelter_code.length === 0) {
      throw({ forbidden: 'kiosk_banner_group shelter_code must be a non-empty string' });
    }
    if (
      typeof newDoc.name !== 'string' ||
      newDoc.name.trim().length === 0 ||
      newDoc.name.trim().length > 60
    ) {
      throw({ forbidden: 'kiosk_banner_group name must be 1-60 characters' });
    }
    if (newDoc.description !== undefined && newDoc.description !== null) {
      if (typeof newDoc.description !== 'string' || newDoc.description.length > 200) {
        throw({ forbidden: 'kiosk_banner_group description must be a string up to 200 characters' });
      }
    }
    var requiredStrings = ['created_at', 'updated_at', 'created_by'];
    for (var i = 0; i < requiredStrings.length; i++) {
      var value = newDoc[requiredStrings[i]];
      if (typeof value !== 'string' || value.length === 0) {
        throw({ forbidden: 'kiosk_banner_group ' + requiredStrings[i] + ' must be a non-empty string' });
      }
    }
  }
}`;
}

/**
 * `by_code` — one row per shelter master, keyed by `shelter.code` (`SH001`).
 * Query with `?key="SH001"&include_docs=true&limit=1`.
 * `by_code_number` — the same masters keyed by their numeric suffix. Query
 * descending with `limit=1` to bootstrap the shelter-code sequence without a
 * full registry scan.
 * `by_normalized_name` — normalized shelter names for duplicate detection on the import
 * path without loading the whole registry for every item (CR-141).
 */
export function buildRegistryDesignDoc(): RegistryDesignDoc {
	return {
		_id: REGISTRY_DESIGN_ID,
		version: REGISTRY_DESIGN_VERSION,
		language: 'javascript',
		views: {
			by_code: {
				map: `function (doc) {
  if (doc.type === 'shelter' && doc.code) {
    emit(doc.code, null);
  }
}`
			},
			by_code_number: {
				map: `function (doc) {
  if (doc.type === 'shelter' && /^SH\\d+$/i.test(doc.code || '')) {
    emit(parseInt(doc.code.slice(2), 10), null);
  }
}`
			},
			by_normalized_name: {
				map: `function (doc) {
  if (doc.type === 'shelter' && doc.name) {
    emit(doc.name.trim().replace(/\\s+/g, ' ').toLowerCase(), null);
  }
}`
			},
			...AUDIT_VIEWS,
			by_name: {
				map: `function (doc) {
  if (doc.type === 'shelter' && doc.name) {
    emit(doc.name.trim().replace(/\\s+/g, ' ').toLowerCase(), null);
  }
}`
			}
		},
		validate_doc_update: buildRegistryValidateDocUpdate()
	};
}

/**
 * Mango index for the shelter banner list (`findRawBanners`). CouchDB only uses a json index
 * when the selector names every indexed field, so this mirrors `{ type, shelter_code }` exactly.
 * The same index also serves `{ type: 'kiosk_banner_group', shelter_code }` group lists.
 */
export const KIOSK_BANNER_MANGO_INDEX = {
	index: { fields: ['type', 'shelter_code'] },
	name: 'kiosk-banner-by-shelter',
	type: 'json'
} as const;

/**
 * Mango index for the system-wide banner group lookup by TV pairing code (`findGroupByTvCode`),
 * mirroring `{ type, tv_code }` exactly. The explicit `ddoc` lets the query pin it with
 * `use_index: [ddoc, name]` (without it CouchDB names the design doc by hash).
 */
export const KIOSK_BANNER_TV_CODE_MANGO_INDEX = {
	index: { fields: ['type', 'tv_code'] },
	ddoc: 'kiosk-banner-group-by-tv-code',
	name: 'kiosk-banner-group-by-tv-code',
	type: 'json'
} as const;

/** Mango indexes deployed with `_design/app`; `POST /_index` is idempotent. */
export const REGISTRY_MANGO_INDEXES = [
	KIOSK_BANNER_MANGO_INDEX,
	KIOSK_BANNER_TV_CODE_MANGO_INDEX
] as const;

/**
 * Path for every shelter doc, and only those. `registry` also holds the central audit log,
 * which only grows, so listing shelters must not read the whole database.
 */
export function registrySheltersPath(): string {
	const range = new URLSearchParams({
		include_docs: 'true',
		startkey: JSON.stringify('shelter:'),
		endkey: JSON.stringify('shelter:\ufff0')
	});
	return `/${REGISTRY_DB}/_all_docs?${range}`;
}

/** Path for a single-shelter lookup by code (already URL-encoded). */
export function registryByCodePath(code: string): string {
	return `/${REGISTRY_DB}/${REGISTRY_DESIGN_ID}/_view/by_code?key=${encodeURIComponent(
		JSON.stringify(code)
	)}&include_docs=true&limit=1`;
}

/** Path for the highest numeric shelter-code suffix. */
export function registryHighestByCodePath(): string {
	return `/${REGISTRY_DB}/${REGISTRY_DESIGN_ID}/_view/by_code_number?descending=true&include_docs=true&limit=1`;
}

/** Path for a normalized shelter-name lookup. */
export function registryByNamePath(name: string): string {
	const normalized = name.trim().replace(/\s+/g, ' ').toLowerCase();
	return `/${REGISTRY_DB}/${REGISTRY_DESIGN_ID}/_view/by_normalized_name?key=${encodeURIComponent(
		JSON.stringify(normalized)
	)}&include_docs=true&limit=1`;
}
