/**
 * CR-281: `qty` (decimal string, up to 4 places) as a whole number of 1/10,000 units, so `_sum`
 * adds integers and never a float. Read back with `new Decimal(units).div(10000)`. A quantity that
 * does not parse counts as 0, and the caller still emits its row.
 */
const QTY_UNITS_JS = `function qtyUnits(qty) {
					var m = /^(\\d+)(?:\\.(\\d{1,4}))?$/.exec(String(qty));
					if (!m) return 0;
					return parseInt(m[1], 10) * 10000 + parseInt(((m[2] || '') + '0000').slice(0, 4), 10);
				}`;

export const SHELTER_DASHBOARD_VIEWS = {
	_id: '_design/app',
	views: {
		occupancy: {
			map: `function (doc) {
				if (doc.type !== 'evacuee' || !doc.current_stay) return;
				emit(doc.current_stay.status, 1);
			}`,
			reduce: '_count'
		},
		// CR-226 (view manifest v8): per-zone occupancy. Emits every status so the Present rule
		// lives in the dashboard domain (`toZoneOccupancies`) and can change without a redeploy.
		occupancy_by_zone: {
			map: `function (doc) {
				if (doc.type !== 'evacuee' || !doc.current_stay || !doc.current_stay.zone) return;
				emit([doc.current_stay.zone, doc.current_stay.status], 1);
			}`,
			reduce: '_count'
		},
		demographics_by_age: {
			map: `function (doc) {
				// In the shelter = active + room_confirmed (CR-170), matching the occupancy KPI.
				if (doc.type !== 'evacuee' || !doc.current_stay) return;
				var s = doc.current_stay.status;
				if (s !== 'active' && s !== 'room_confirmed') return;
				emit(doc.birth_year || null, 1);
			}`,
			reduce: '_count'
		},
		demographics_by_country: {
			map: `function (doc) {
				// In the shelter = active + room_confirmed (CR-170), matching the occupancy KPI.
				if (doc.type !== 'evacuee' || !doc.current_stay) return;
				var s = doc.current_stay.status;
				if (s !== 'active' && s !== 'room_confirmed') return;
				var c = (doc.country || '').trim().toUpperCase() || 'UNKNOWN';
				emit(c, 1);
			}`,
			reduce: '_count'
		},
		// #1502 (view manifest v9): age x country cross-tab for the system overview, so the BFF no
		// longer pulls every evacuee through _find. Key = [country, birth_year|null].
		demographics_by_country_age: {
			map: `function (doc) {
				if (doc.type !== 'evacuee' || !doc.current_stay) return;
				var s = doc.current_stay.status;
				if (s !== 'active' && s !== 'room_confirmed') return;
				var c = (doc.country || '').trim().toUpperCase() || 'UNKNOWN';
				emit([c, doc.birth_year || null], 1);
			}`,
			reduce: '_count'
		},
		// #1502 (view manifest v9): pre-registered evacuees ordered by registration time, so the
		// system overview pages them at the DB (descending + limit/skip) instead of slicing in Node.
		// Same membership rule as the overview's pre-registration list.
		prereg_by_created: {
			map: `function (doc) {
				if (doc.type !== 'evacuee') return;
				var stay = doc.current_stay || {};
				var via = doc.registered_via;
				if (
					stay.status !== 'pre_registered' &&
					via !== 'web' && via !== 'kiosk' && via !== 'backoffice' && via !== 'import'
				) return;
				emit(doc.created_at || stay.since || '', 1);
			}`,
			reduce: '_count'
		},
		registrations_by_date_status: {
			map: `function (doc) {
				// preregister: evacuees registered in advance (web / kiosk / api), counted on the day
				// the registration was created. 'staff' is onsite registration, so it is not counted.
				if (doc.type === 'evacuee') {
					var via = doc.registered_via;
					if (via !== 'web' && via !== 'kiosk' && via !== 'api') return;
					if (!doc.created_at) return;
					if (doc.current_stay && doc.current_stay.status === 'cancelled') return;
					var created = new Date(doc.created_at);
					created.setUTCHours(created.getUTCHours() + 7);
					emit([created.toISOString().slice(0, 10), 'preregister'], 1);
					return;
				}

				if (doc.type !== 'movement' || !doc.occurred_at) return;

				// ปรับ Timezone +07:00 (Thailand) ก่อนตัดวันที่ เพื่อไม่ให้ movement ตอนเช้าตรู่ตกไปอยู่วันก่อนหน้า (UTC offset)
				var dt = new Date(doc.occurred_at);
				dt.setUTCHours(dt.getUTCHours() + 7);
				var date = dt.toISOString().slice(0, 10);

				var series;

				if (doc.action === 'check_in' || doc.action === 'transfer_in') {
					series = 'checkin';
				} else if (doc.action === 'check_out' || doc.action === 'transfer_out') {
					series = 'checkout';
				} else {
					return;
				}

				emit([date, series], 1);
			}`,
			reduce: '_count'
		},
		// #658: per-pool item totals over the append-only entry/move/void event log.
		// A void subtracts the entry from the pool it resolved to at void time (nets it out).
		// value = [qty, entry_count]; a move subtracts from the source pool and adds to the target.
		// group_level=1 -> per pool, 2 -> per item, 3 -> per entry (net count 1 = present).
		bulk_return_pool_item_totals: {
			map: `function (doc) {
				if (doc.type === 'bulk_return_entry') {
					emit([doc.pool_id, doc.item_id, doc._id], [parseFloat(doc.qty), 1]);
				} else if (doc.type === 'bulk_return_entry_move') {
					var moved = parseFloat(doc.qty);
					emit([doc.from_pool_id, doc.item_id, doc.entry_id], [-moved, -1]);
					emit([doc.to_pool_id, doc.item_id, doc.entry_id], [moved, 1]);
					} else if (doc.type === 'bulk_return_entry_void') {
						emit([doc.pool_id, doc.item_id, doc.entry_id], [-parseFloat(doc.qty), -1]);
				}
			}`,
			reduce: '_sum'
		},
		// #821 (view manifest v7): the "รับแล้ว" search by donor name and by item. A Mango index
		// cannot match one word of `donor.name` or one entry of `items[]`; a view emits one row
		// per key. Each key at most once per donation, so a paged read never repeats a document.
		// Key = [searched value, received_at], value null (the document comes via include_docs).
		donation_received_by_name: {
			// The normalization is `normalizeDonorNameKey` (donations/domain/received-search.ts):
			// NFKC, lowercase, trim, collapse runs of whitespace. Keep the two in step.
			map: `function (doc) {
				if (doc.type !== 'donation' || doc.status !== 'received') return;
				if (!doc.donor || typeof doc.donor.name !== 'string') return;
				var whole = doc.donor.name.normalize('NFKC').toLowerCase().trim().replace(/\\s+/g, ' ');
				if (!whole) return;
				var receivedAt = doc.received_at || '';
				var keys = [whole].concat(whole.split(' '));
				var seen = {};
				for (var i = 0; i < keys.length; i++) {
					var k = keys[i];
					if (!k || seen['k:' + k]) continue;
					seen['k:' + k] = true;
					emit([k, receivedAt], null);
				}
			}`
		},
		donation_received_by_item: {
			map: `function (doc) {
				if (doc.type !== 'donation' || doc.status !== 'received') return;
				if (!doc.items || !doc.items.length) return;
				var receivedAt = doc.received_at || '';
				var seen = {};
				for (var i = 0; i < doc.items.length; i++) {
					var itemId = doc.items[i] && doc.items[i].item_id;
					if (typeof itemId !== 'string' || !itemId || seen['i:' + itemId]) continue;
					seen['i:' + itemId] = true;
					emit([itemId, receivedAt], null);
				}
			}`
		},
		station_logs_by_station: {
			// CR-192: raw per-event rows; start/complete pairing happens in the BFF (a map cannot
			// join across docs). Date-first key so the range is filtered inside CouchDB.
			map: `function (doc) {
				if (doc.type !== 'station_log' || !doc.occurred_at) return;
				var dt = new Date(doc.occurred_at);
				if (isNaN(dt.getTime())) return;
				// +07:00 (Thailand) before cutting the date, same as registrations_by_date_status.
				dt.setUTCHours(dt.getUTCHours() + 7);
				// Amendment 2 (FR-STL-30): the actor is the kiosk device or the staff user.
				var actor = doc.channel === 'kiosk' ? doc.device_id : doc.created_by;
				emit(
					[dt.toISOString().slice(0, 10), doc.station, doc.channel, doc.evacuee_id],
					{ action: doc.action, occurred_at: doc.occurred_at, actor: actor || null }
				);
			}`
		},
		// CR-281 (view manifest v15), part A: the numbers of one ticket's distribution history.
		// Key = [ticket_id, chip], and [ticket_id, 'person', type, id] for a log that still counts.
		distribution_log_by_ticket: {
			map: `function (doc) {
				if (doc.type !== 'distribution_log' || typeof doc.ticket_id !== 'string') return;
				emit([doc.ticket_id, 'all'], null);
				if (doc.is_override === true) emit([doc.ticket_id, 'override'], null);
				if (doc.is_expired_warning === true) emit([doc.ticket_id, 'expired'], null);
				if (doc.status === 'voided') {
					emit([doc.ticket_id, 'voided'], null);
					return;
				}
				emit([doc.ticket_id, 'person', doc.recipient_type, doc.recipient_id || doc._id], null);
			}`,
			reduce: '_count'
		},
		// CR-281 part A: how much of each item a ticket has handed out.
		distribution_log_by_ticket_item: {
			map: `function (doc) {
				${QTY_UNITS_JS}
				if (doc.type !== 'distribution_log' || doc.status === 'voided') return;
				if (typeof doc.ticket_id !== 'string' || !doc.ticket_id) return;
				if (typeof doc.item_id !== 'string' || !doc.item_id) return;
				emit([doc.ticket_id, doc.item_id], qtyUnits(doc.qty));
			}`,
			reduce: '_sum'
		},
		// CR-281 part B: hand-outs per item and recipient. A null recipient is one served outside.
		distribution_log_by_item_recipient: {
			map: `function (doc) {
				${QTY_UNITS_JS}
				if (doc.type !== 'distribution_log' || doc.status === 'voided') return;
				if (typeof doc.item_id !== 'string' || !doc.item_id) return;
				var recipient =
					typeof doc.recipient_id === 'string' && doc.recipient_id ? doc.recipient_id : null;
				emit([doc.item_id, recipient], [qtyUnits(doc.qty), 1]);
			}`,
			reduce: '_sum'
		},
		// CR-281 part C: stock movement counts per Bangkok day. The group must match
		// `toLedgerRow().group` (operations/ui/ledger/ledger-view.ts); views.test.ts compares them.
		stock_ledger_movements: {
			map: `function (doc) {
				if (doc.type !== 'stock_ledger' || !doc.occurred_at) return;
				var dt = new Date(doc.occurred_at);
				if (isNaN(dt.getTime())) return;
				dt.setUTCHours(dt.getUTCHours() + 7);
				var day = dt.toISOString().slice(0, 10);
				var groups = {
					receive: 'in', donation: 'in', distribution_return: 'in',
					distribute: 'out', requisition: 'out',
					transfer_out: 'transfer', transfer_in: 'transfer', adjust: 'adjust'
				};
				if (!Object.prototype.hasOwnProperty.call(groups, doc.reason)) return;
				var group = groups[doc.reason];
				var negative = String(doc.qty).charAt(0) === '-';
				if (
					doc.reason === 'adjust' && doc.adjust_reason === 'found' && !negative &&
					doc.lot && doc.lot.self_purchased === true
				) group = 'self_purchased';
				emit([group, '', day], null);
				if (doc.reason === 'requisition') emit(['out', 'requisition', day], null);
				if (group === 'transfer') emit(['transfer', doc.reason, day], null);
				if (doc.reason === 'donation' && doc.ref_id) {
					emit(['in', 'donation_source', day, doc.ref_id], null);
				}
				if (group === 'self_purchased') emit(['self_purchased', 'item', doc.item_id], null);
				if (group === 'adjust') {
					if (negative) emit(['adjust', 'written_off', day], null);
					var known = ['expired', 'damaged', 'count_mismatch', 'lost', 'found', 'merge'];
					var why = known.indexOf(doc.adjust_reason) === -1 ? 'other' : doc.adjust_reason;
					emit(['adjust', 'reason:' + why, day], null);
				}
			}`,
			reduce: '_count'
		},
		// CR-281 part E: the volunteer list and its tab counts. Keys carry only a group, a rank and
		// the _id, never anything personal. A skill waits for review while its entry is pending and
		// the volunteer still lists it.
		volunteer_people: {
			map: `function (doc) {
				if (doc.type !== 'volunteer') return;
				function norm(code) {
					return String(code).trim().toLowerCase().normalize('NFC');
				}
				var identity = doc.identity_verification && doc.identity_verification.status;
				if (!identity) identity = doc.identity_verified === true ? 'verified' : 'pending';
				var identityOpen = identity !== 'verified';
				var skills = (doc.skills || []).map(norm);
				var records = doc.skill_verifications || {};
				var skillOpen = Object.keys(records).some(function (code) {
					var record = records[code];
					return !!record && record.status === 'pending' && skills.indexOf(norm(code)) !== -1;
				});
				var open = identityOpen || skillOpen;
				var closed = doc.status === 'inactive' ? 1 : 0;
				emit(['all', closed ? 2 : open ? 0 : 1, doc._id], null);
				emit([open ? 'pending' : 'ready', closed, doc._id], null);
				if (identityOpen) emit(['pending:identity', closed, doc._id], null);
				if (skillOpen) emit(['pending:skill', closed, doc._id], null);
			}`,
			reduce: '_count'
		}
	}
};
