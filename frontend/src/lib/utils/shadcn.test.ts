import { describe, expect, it } from 'vitest';
import { cn } from './shadcn';

describe('cn — type scale', () => {
	it('keeps a type-scale size next to a text colour', () => {
		expect(cn('text-body', 'text-muted-foreground')).toBe('text-body text-muted-foreground');
	});

	it('lets a type-scale size replace the built-in size', () => {
		expect(cn('text-xs font-medium', 'text-overline')).toBe('font-medium text-overline');
	});

	it('still merges two colours', () => {
		expect(cn('text-foreground', 'text-muted-foreground')).toBe('text-muted-foreground');
	});
});
