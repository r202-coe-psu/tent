/** What this deployment offers, read from FastAPI to hide menus and pages (FR-13) and pick paths (FR-14). */
export { isPageOffered, type GroupRoute, type ModuleStatus } from './domain/module-status';
export { routeOfGroup, useModuleStatus } from './application/queries';
export { default as ModuleOffPage } from './ui/module-off-page.svelte';
