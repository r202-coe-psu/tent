import { describe, expect, it } from 'vitest';
import { actorLabel, isSystemActor } from './actor-label';
import { describeCheckEvent } from './check-event-source';

describe('actorLabel (#1520)', () => {
	it('puts system markers in Thai and leaves a person as is', () => {
		expect(actorLabel('system:auto-close')).toBe('ระบบ (ปิดกะอัตโนมัติ)');
		expect(actorLabel('volunteer_portal')).toBe('อาสาสมัคร (ผ่านพอร์ทัล)');
		expect(actorLabel('worker')).toBe('ระบบ');
		expect(actorLabel('admin')).toBe('admin');
		expect(actorLabel('  ')).toBeNull();
		expect(isSystemActor('system:auto-close')).toBe(true);
		expect(isSystemActor('admin')).toBe(false);
	});
});

describe('describeCheckEvent for an automatic close (#1520)', () => {
	it('names the system in Thai, never the raw marker', () => {
		const d = describeCheckEvent({
			kind: 'check_out',
			method: 'manual_override',
			by: 'system:auto-close',
			reason: 'ปิดกะอัตโนมัติ: ไม่ได้เช็คเอาต์ภายใน 1 วันหลังจบกะ',
			volunteerName: 'สมชาย'
		});
		expect(d.actorLine).toBe('ระบบ (ปิดกะอัตโนมัติ)');
		expect(d.sourceLabel).toBe('ระบบปิดกะอัตโนมัติ');
		expect(JSON.stringify(d)).not.toContain('system:auto-close');
	});
});
