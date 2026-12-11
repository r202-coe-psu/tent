import { z } from 'zod';
import {
	externalInvariantIssues,
	shelterBaseSchema,
	type Shelter,
	type SubStorageItem
} from './schema';
import { sameSubStorage } from './storage-points';
import { zoneRuleIssues } from './zone-capacity';

/**
 * The shelter edit form: the stored fields plus the `_rev` and points of the doc they were loaded
 * from (CR-230 A1). Both ride inside the form data, so anything that rewrites the fields (the query
 * reseed, superforms' own write-back after submit) rewrites them too, and a save can never send a
 * `_rev` newer than its content. `_loaded_sub_storage` is not validated: it is a snapshot, not input.
 */
export const shelterFormSchema = shelterBaseSchema
	.extend({
		_rev: z.string().optional(),
		_loaded_sub_storage: z.array(z.any()).optional()
	})
	.superRefine((value, ctx) => {
		const issues = [
			...externalInvariantIssues(value, { requireCapacity: false }),
			...zoneRuleIssues(value)
		];
		for (const issue of issues) {
			ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
		}
	});
export type ShelterForm = z.infer<typeof shelterFormSchema>;

/** The stored fields only, without the form's load bookkeeping. */
export function withoutFormMeta(data: ShelterForm): Shelter {
	const fields: Partial<ShelterForm> = { ...data };
	delete fields._rev;
	delete fields._loaded_sub_storage;
	return fields as Shelter;
}

/** True when the form changed the points it loaded. */
export function editsSubStorage(data: ShelterForm): boolean {
	return !sameSubStorage(
		data.common_areas?.sub_storage,
		data._loaded_sub_storage as SubStorageItem[] | undefined
	);
}
