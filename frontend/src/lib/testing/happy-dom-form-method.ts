// Test-only: happy-dom returns `form.method` verbatim ("POST"), browsers normalize it to "post".
// SvelteKit's dev-only `use:enhance` guard compares against the lowercase value.
Object.defineProperty(HTMLFormElement.prototype, 'method', {
	configurable: true,
	get(this: HTMLFormElement) {
		return (this.getAttribute('method') || 'get').toLowerCase();
	}
});
