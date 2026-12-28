/**
 * CouchDB pieces for `audit` entries, shared by the `shelter_*` and `audit_log` design docs
 * (schema.md §2.12). Pure, so the plain-`tsx` deploy scripts can import it.
 */

/** What the reader filters and counts on, so it opens only the documents it shows. */
const SUMMARY = `  var summary = {
    created_by: doc.created_by,
    action: doc.action,
    event: doc.event,
    target_type: doc.target_type,
    target_id: doc.target_id
  };`;

/**
 * Maps the stored `action` to the reader's 5 filter buckets (`toAuditEvent` in
 * `audit-log/domain/audit-event.ts`): stored `created` with an `event` indexes as `create`,
 * and feature-written entries without an `event` (e.g. `export`, `manual_adjust`) index as `other`.
 */
const VIEW_ACTION = `  var viewAction = 'other';
  if (doc.event) {
    if (doc.action === 'created') viewAction = 'create';
    else if (doc.action === 'update' || doc.action === 'delete' || doc.action === 'status_change') viewAction = doc.action;
  }`;

/**
 * `audit_by_type`, `audit_by_action` and `audit_by_type_action` let a filter on those alone reach
 * entries older than the newest window of the time view.
 *
 * `audit_by_target` also lists a `medical` entry under its evacuee, so a person's timeline is one
 * range read. Entries without `created_by` are the old zone copies; the real
 * event is in the shelter database, so every view leaves them out.
 */
export const AUDIT_VIEWS = {
	audit_by_occurred_at: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${SUMMARY}
  emit(doc.occurred_at, summary);
}`
	},
	audit_by_target: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${SUMMARY}
  emit([doc.target_type, doc.target_id, doc.occurred_at], summary);
  if (doc.target_type === 'medical' && doc.context && doc.context.evacuee_id) {
    emit(['evacuee', doc.context.evacuee_id, doc.occurred_at], summary);
  }
}`
	},
	audit_by_actor: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${SUMMARY}
  emit([doc.created_by, doc.occurred_at], summary);
}`
	},
	audit_by_type: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${SUMMARY}
  emit([doc.target_type, doc.occurred_at], summary);
}`
	},
	audit_by_action: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${VIEW_ACTION}
${SUMMARY}
  emit([viewAction, doc.occurred_at], summary);
}`
	},
	audit_by_type_action: {
		map: `function (doc) {
  if (doc.type !== 'audit' || !doc.created_by || !doc.occurred_at) return;
${VIEW_ACTION}
${SUMMARY}
  emit([doc.target_type, viewAction, doc.occurred_at], summary);
}`
	}
} as const;

/**
 * ES5 function for a `validate_doc_update` body: shape of a new `audit` entry, and for anyone but
 * the server credential that the entry names the session user, does not claim another kind of
 * author or `source: 'bff'`, and carries a real time. An entry can never be removed, so one dated
 * years ahead would stay on top of the log. A day of slack covers a device with a wrong clock.
 */
export const AUDIT_VDU_FUNCTION = `function assertAuditEntry(doc, userName, isServer) {
    function deny(message) { throw({ forbidden: 'audit ' + message }); }
    if (!isServer && doc.created_by !== userName) {
      deny('created_by must match the authenticated user');
    }
    if (!isServer && doc.source === 'bff') deny('source bff is written by the server only');
    if (typeof doc._id !== 'string' || doc._id.indexOf('audit:') !== 0) deny('_id must start with audit:');
    if (doc.schema_v !== 1 && doc.schema_v !== 2) deny('schema_v must be 1 or 2');
    var required = ['created_by', 'action', 'target_type', 'target_id', 'occurred_at'];
    for (var i = 0; i < required.length; i++) {
      if (typeof doc[required[i]] !== 'string' || !doc[required[i]]) {
        deny(required[i] + ' must be a non-empty string');
      }
    }
    if (!isServer) {
      if (doc.actor_kind !== undefined && doc.actor_kind !== 'user') {
        deny('actor_kind must be user');
      }
      if (!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$/.test(doc.occurred_at)) {
        deny('occurred_at must be an ISO UTC time');
      }
      if (!(Date.parse(doc.occurred_at) <= Date.now() + 86400000)) {
        deny('occurred_at must not be in the future');
      }
    }
    var optional = ['event', 'source_ref', 'actor_kind'];
    for (var j = 0; j < optional.length; j++) {
      if (doc[optional[j]] !== undefined && typeof doc[optional[j]] !== 'string') {
        deny(optional[j] + ' must be a string');
      }
    }
    if (doc.source !== undefined && doc.source !== 'bff' && doc.source !== 'browser') {
      deny('source must be bff or browser');
    }
    if (doc.changes_unknown !== undefined && typeof doc.changes_unknown !== 'boolean') {
      deny('changes_unknown must be a boolean');
    }
    if (doc.changes !== undefined) {
      if (!Array.isArray(doc.changes)) deny('changes must be an array');
      for (var k = 0; k < doc.changes.length; k++) {
        if (!doc.changes[k] || typeof doc.changes[k].field !== 'string' || !doc.changes[k].field) {
          deny('changes must name a field');
        }
        if (doc.changes[k].masked !== undefined) {
          if (doc.changes[k].masked !== true) deny('masked must be true');
          if (doc.changes[k].from !== undefined || doc.changes[k].to !== undefined) {
            deny('a masked change must not carry from or to');
          }
        }
      }
    }
  }`;
