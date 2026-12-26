import { describe, expect, it } from 'vitest';
import { historyRecipientIds, historyRecipientNames, staffIdsByName } from './distribution-history';

describe('historyRecipientIds', () => {
	it('returns sorted unique ids per recipient type and skips outside recipients', () => {
		const ids = historyRecipientIds([
			{ recipient_type: 'evacuee', recipient_id: 'evacuee:b' },
			{ recipient_type: 'evacuee', recipient_id: 'evacuee:a' },
			{ recipient_type: 'evacuee', recipient_id: 'evacuee:b' },
			{ recipient_type: 'volunteer', recipient_id: 'volunteer:z' },
			{ recipient_type: 'staff', recipient_id: 'user:desk' },
			{ recipient_type: 'outside', recipient_id: null }
		]);
		expect(ids).toEqual({
			evacueeIds: ['evacuee:a', 'evacuee:b'],
			volunteerIds: ['volunteer:z'],
			staffIds: ['user:desk']
		});
	});
});

describe('historyRecipientNames', () => {
	it('maps ids to plain names with the nickname in brackets and no volunteer prefix', () => {
		const names = historyRecipientNames([
			{ _id: 'evacuee:A', first_name: 'มาลี', last_name: 'ศรีสุข', nickname: 'ลี' },
			{ _id: 'volunteer:B', first_name: 'สมศักดิ์', last_name: 'ใจดี' }
		]);
		expect(names.get('evacuee:A')).toBe('มาลี ศรีสุข (ลี)');
		expect(names.get('volunteer:B')).toBe('สมศักดิ์ ใจดี');
	});
});

describe('staffIdsByName', () => {
	const directory = [
		{ name: 'desk01', display_name: 'Malee Srisuk' },
		{ name: 'malee02', display_name: null },
		{ name: 'desk03', display_name: 'สมชาย ใจดี' }
	];

	it('matches the display name or the username, any case', () => {
		expect(staffIdsByName(directory, 'MALEE')).toEqual(['user:desk01', 'user:malee02']);
		expect(staffIdsByName(directory, 'ใจดี')).toEqual(['user:desk03']);
		expect(staffIdsByName(directory, 'nobody')).toEqual([]);
	});
});
