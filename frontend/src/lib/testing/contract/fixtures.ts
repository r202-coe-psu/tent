/** A mobile number no other case has: contract files share one database and never clean up. */
export function randomPhone(): string {
	return `08${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
}

const LETTERS = 'กขคงจฉชดตถทนบปผพมยรลวสหอ';

/** A Thai word no other case has. Not an id: the people search opens a record when given one. */
export function randomName(): string {
	return Array.from({ length: 12 }, () => LETTERS[Math.floor(Math.random() * 24)]).join('');
}
