import { describe, expect, it } from 'vitest';
import { filterJobsByTitle } from './job-title-search';

const jobs = [
	{ title: 'ผู้ช่วยครัว' },
	{ title: 'Kitchen Helper' },
	{ title: 'ดูแลเด็ก (กะเช้า)' }
];

describe('filterJobsByTitle', () => {
	it('matches part of a Thai title', () => {
		expect(filterJobsByTitle(jobs, 'ครัว')).toEqual([{ title: 'ผู้ช่วยครัว' }]);
	});

	it('ignores case and surrounding spaces', () => {
		expect(filterJobsByTitle(jobs, '  kitchen ')).toEqual([{ title: 'Kitchen Helper' }]);
	});

	it('reads the text literally, so regex characters never widen the match', () => {
		expect(filterJobsByTitle(jobs, '(กะเช้า)')).toEqual([{ title: 'ดูแลเด็ก (กะเช้า)' }]);
		expect(filterJobsByTitle(jobs, '.*')).toEqual([]);
	});

	it('keeps every job when the text is blank', () => {
		expect(filterJobsByTitle(jobs, '   ')).toHaveLength(3);
	});
});
