/** What an edge answers, with status 403, to work that only central does. */

/** CR-171 FR-13: writes of `_users`. */
export const EDGE_USERS_READONLY_MESSAGE = 'แก้ไขบัญชีได้เฉพาะที่ระบบกลาง';
/** FR-29: writes of data the edge has a copy of. */
export const EDGE_READONLY_MESSAGE = 'แก้ไขได้เฉพาะที่ระบบกลาง';
/** FR-29: work the edge does not do at all. */
export const EDGE_NOT_OFFERED_MESSAGE = 'ใช้งานได้เฉพาะที่ระบบกลาง';

const MESSAGES = [EDGE_USERS_READONLY_MESSAGE, EDGE_READONLY_MESSAGE, EDGE_NOT_OFFERED_MESSAGE];

/** True for one of these refusals — a real answer, not a permission/session problem. */
export function isEdgeRefusal(err: unknown): boolean {
	return err instanceof Error && MESSAGES.some((message) => err.message.startsWith(message));
}
