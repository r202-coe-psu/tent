// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import AuditEventList from './audit-event-list.svelte';
import type { AuditEventView } from '../domain/audit-query';

const item: AuditEventView = {
	_id: 'audit:01',
	occurred_at: '2026-11-17T03:00:00.000Z',
	actor: { name: 'sm.user', kind: 'user', display_name: 'สมศรี ใจงาม' },
	action: 'update',
	event: 'shelter.updated',
	entity: { type: 'shelter', id: 'SH001', label: 'ศูนย์ A' },
	shelter_code: 'SH001',
	changes: [{ field: 'capacity', from: 120, to: 150 }, { field: 'contact' }],
	reason: null,
	source: 'bff'
};

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('AuditEventList', () => {
	it('shows who did what to which record, and the changes on demand', () => {
		instance = mount(AuditEventList, { target: document.body, props: { items: [item] } });
		const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
		expect(text()).toContain('แก้ไขข้อมูลศูนย์');
		expect(text()).toContain('ศูนย์ A');
		expect(text()).toContain('สมศรี ใจงาม');
		expect(text()).not.toContain('ค่าเดิม');

		flushSync();
		document.body.querySelector<HTMLButtonElement>('button')!.click();
		flushSync();
		const rows = [...document.body.querySelectorAll('table tr')].map((row) =>
			[...row.children].map((cell) => cell.textContent?.trim())
		);
		expect(rows).toEqual([
			['ข้อมูล', 'ค่าเดิม', 'ค่าใหม่'],
			['ความจุสูงสุด', '120', '150'],
			['ข้อมูลติดต่อ', '-', '-']
		]);
		const dialog = document.body.querySelector('[role=dialog]')?.textContent ?? '';
		expect(dialog).toContain('แก้ไขข้อมูลศูนย์');
		expect(dialog).toContain('โดย สมศรี ใจงาม');
	});

	it('names the department of an entry, and nothing for an older one', () => {
		instance = mount(AuditEventList, {
			target: document.body,
			props: {
				items: [
					{ ...item, module: 'registration' },
					{ ...item, _id: 'audit:02' }
				]
			}
		});
		const rows = [...document.body.querySelectorAll('li')].map((li) => li.textContent ?? '');
		expect(rows[0]).toContain('ทะเบียน');
		expect(rows[0]).toContain('ฝ่าย');
		expect(rows[1]).not.toContain('ฝ่าย');
	});

	it('says in words when a side of the change has no value', () => {
		const created = { ...item, changes: [{ field: 'capacity', from: null, to: 0 }] };
		instance = mount(AuditEventList, { target: document.body, props: { items: [created] } });
		flushSync();
		document.body.querySelector<HTMLButtonElement>('button')!.click();
		flushSync();
		const cells = [...document.body.querySelectorAll('td')].map((td) => td.textContent?.trim());
		expect(cells).toEqual(['ไม่มีข้อมูล', '0']);
	});

	it('lists entries of two databases that share an _id, each with its own details', () => {
		const other = { ...item, shelter_code: 'SH002', reason: 'อีกศูนย์' };
		instance = mount(AuditEventList, {
			target: document.body,
			props: { items: [item, other], showShelter: true }
		});
		const buttons = document.body.querySelectorAll<HTMLButtonElement>('button');
		expect(buttons).toHaveLength(2);
		flushSync();
		buttons[1].click();
		flushSync();
		const dialogs = document.body.querySelectorAll('[role=dialog]');
		expect(dialogs).toHaveLength(1);
		expect(dialogs[0].textContent).toContain('อีกศูนย์');
	});

	it('shows a person by name with a short id, and by full id when there is no name', () => {
		const named: AuditEventView = {
			...item,
			entity: { type: 'evacuee', id: 'evacuee:seed-st:sh002:0349', label: 'สมชาย ใจดี' }
		};
		const unnamed: AuditEventView = {
			...named,
			_id: 'audit:02',
			entity: { ...named.entity, label: null }
		};
		instance = mount(AuditEventList, { target: document.body, props: { items: [named, unnamed] } });
		const rows = [...document.body.querySelectorAll('li')].map((li) => li.textContent ?? '');
		expect(rows[0]).toContain('สมชาย ใจดี');
		expect(rows[0]).toContain('รหัส 0349');
		expect(rows[0]).not.toContain('evacuee:seed-st');
		expect(rows[1]).toContain('evacuee:seed-st:sh002:0349');
		expect(rows[1]).not.toContain('รหัส');
	});

	it('does not repeat a reason that is already the title', () => {
		const closed: AuditEventView = {
			...item,
			event: 'shelter_closed',
			reason: 'shelter_closed',
			changes: undefined,
			source: null
		};
		instance = mount(AuditEventList, { target: document.body, props: { items: [closed] } });
		expect(document.body.textContent).toContain('ปรับสถานะของผู้พักพิงเนื่องจากปิดศูนย์');
		expect(document.body.textContent).not.toContain('shelter_closed');
		expect(document.body.querySelector('button')).toBeNull();
	});

	it('shows a compaction notice when changes_unknown is true', () => {
		const compacted: AuditEventView = {
			...item,
			_id: 'audit:rev:compacted',
			changes: undefined,
			changes_unknown: true,
			source: null
		};
		instance = mount(AuditEventList, { target: document.body, props: { items: [compacted] } });
		const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');

		flushSync();
		document.body.querySelector<HTMLButtonElement>('button')!.click();
		flushSync();
		expect(text()).toContain(
			'ไม่สามารถเปรียบเทียบรายละเอียดการแก้ไขได้ (ข้อมูลเวอร์ชันก่อนหน้าถูกบีบอัดแล้ว)'
		);
	});
});
