import { SHELTER_DASHBOARD_VIEWS } from '../../src/lib/features/shelters/domain/views';

/** Path of the view behind the People tab, below the database (CR-281 part E). */
export const VOLUNTEER_PEOPLE_VIEW = '_design/app/_view/volunteer_people';

type Row = { id: string; key: unknown[]; value: null };
type Emit = (key: unknown[], value: null) => void;

/** What CouchDB answers for {@link VOLUNTEER_PEOPLE_VIEW}, from the real map function. */
export function volunteerPeopleView(
	docs: readonly Record<string, unknown>[],
	params: URLSearchParams
): { rows: unknown[] } {
	const rows: Row[] = [];
	const map = new Function(
		'emit',
		`return (${SHELTER_DASHBOARD_VIEWS.views.volunteer_people.map});`
	);
	for (const doc of docs) {
		(
			map(((key, value) => rows.push({ id: String(doc._id), key, value })) as Emit) as (
				d: unknown
			) => void
		)(doc);
	}
	if (params.has('group_level')) {
		const counts = new Map<unknown, number>();
		for (const { key } of rows) counts.set(key[0], (counts.get(key[0]) ?? 0) + 1);
		return { rows: [...counts].map(([group, value]) => ({ key: [group], value })) };
	}
	const [group] = JSON.parse(params.get('startkey') ?? '[]') as string[];
	const sortKey = (row: Row) => JSON.stringify(row.key);
	const skip = Number(params.get('skip') ?? 0);
	return {
		rows: rows
			.filter((row) => row.key[0] === group)
			.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1))
			.slice(skip, skip + Number(params.get('limit') ?? rows.length))
	};
}
