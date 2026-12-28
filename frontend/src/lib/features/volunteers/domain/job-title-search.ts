/** Jobs whose title contains `text` (ignoring case and surrounding spaces); blank text keeps all. */
export function filterJobsByTitle<T extends { title: string }>(
	jobs: readonly T[],
	text: string
): T[] {
	const needle = text.trim().toLocaleLowerCase();
	if (needle === '') return [...jobs];
	return jobs.filter((j) => j.title.toLocaleLowerCase().includes(needle));
}
