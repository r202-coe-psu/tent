/**
 * Canonical Security Questions Catalog.
 * Shared by both client (forms/options) and server (validation/labels).
 *
 * Accounts may still store a retired id (`birth_province`, #1801: too few possible answers), so
 * check a stored id with {@link isActiveSecurityQuestion} before accepting it.
 */

export interface SecurityQuestion {
	id: string;
	label: string;
}

export const SECURITY_QUESTIONS: readonly SecurityQuestion[] = [
	{ id: 'high_school', label: 'โรงเรียนมัธยมที่คุณเคยศึกษาคือที่ใด?' },
	{ id: 'first_pet', label: 'สัตว์เลี้ยงตัวแรกของคุณชื่ออะไร?' },
	{ id: 'primary_school', label: 'โรงเรียนประถมที่คุณเคยศึกษาคือที่ใด?' },
	{ id: 'favorite_teacher', label: 'คุณครูที่คุณประทับใจมากที่สุดชื่ออะไร?' },
	{ id: 'first_workplace', label: 'สถานที่ทำงานหรือบริษัทแห่งแรกของคุณคือที่ใด?' }
] as const;

export const SECURITY_QUESTION_IDS = SECURITY_QUESTIONS.map((q) => q.id) as [string, ...string[]];

/** False for a retired or unknown question id. */
export function isActiveSecurityQuestion(questionId: string): boolean {
	return SECURITY_QUESTIONS.some((q) => q.id === questionId);
}

export function getSecurityQuestionLabel(questionId: string): string | null {
	const found = SECURITY_QUESTIONS.find((q) => q.id === questionId);
	return found ? found.label : null;
}
