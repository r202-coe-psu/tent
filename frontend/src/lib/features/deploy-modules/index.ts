/** What this deployment offers, read from FastAPI to hide menus and pages (FR-13). */
export { isPageOffered, type ModuleStatus } from './domain/module-status';
export { useModuleStatus } from './application/queries';
export { default as ModuleOffPage } from './ui/module-off-page.svelte';
