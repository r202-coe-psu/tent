import { describe, expect, it } from 'vitest';
import { H, normalizeHeader, ZONE_SHEET_NAME } from '../domain/columns';
import { parseShelterWorkbook } from './parse';
import { buildShelterTemplateBlob } from './template';

const MASTERS = {
	shelter_type: [{ value: 'school', label: 'โรงเรียน' }],
	site_kind: [{ value: 'evacuation_center', label: 'ศูนย์พักพิง' }]
};

async function generateAndParse() {
	const blob = await buildShelterTemplateBlob(MASTERS, { withSample: true });
	const file = new File([await blob.arrayBuffer()], 'template.xlsx');
	return parseShelterWorkbook(file);
}

describe('normalizeHeader', () => {
	it('strips the required marker from a header cell', () => {
		expect(normalizeHeader('ชื่อศูนย์พักพิง *')).toBe('ชื่อศูนย์พักพิง');
		expect(normalizeHeader(' ความจุสูงสุด (คน)  * ')).toBe('ความจุสูงสุด (คน)');
	});

	it('leaves an unmarked header untouched', () => {
		expect(normalizeHeader('จังหวัด')).toBe('จังหวัด');
	});

	it('reads the retired shelter-type header as the current ประเภทอาคาร column', () => {
		expect(normalizeHeader('ประเภทศูนย์พักพิง')).toBe('ประเภทอาคาร');
		expect(normalizeHeader('ประเภทศูนย์พักพิง *')).toBe('ประเภทอาคาร');
	});

	it('keeps the current shelter-type header as is, with or without the marker', () => {
		expect(normalizeHeader('ประเภทอาคาร')).toBe('ประเภทอาคาร');
		expect(normalizeHeader('ประเภทอาคาร *')).toBe('ประเภทอาคาร');
	});

	it('reads the retired ชนิดสถานที่ header as the current ประเภทศูนย์ column', () => {
		expect(normalizeHeader('ชนิดสถานที่')).toBe('ประเภทศูนย์');
		expect(normalizeHeader('ชนิดสถานที่ *')).toBe('ประเภทศูนย์');
		expect(normalizeHeader('ประเภทศูนย์')).toBe('ประเภทศูนย์');
	});

	it('does not mistake Object.prototype keys for retired headers', () => {
		expect(normalizeHeader('constructor')).toBe('constructor');
	});

	it('reduces a standalone marker cell to an empty (ignored) header', () => {
		expect(normalizeHeader('*')).toBe('');
	});
});

describe('template → parse round trip', { timeout: 20_000 }, () => {
	it('reads back required columns whose header carries the "*" marker', async () => {
		const { shelters, zones, foodDistributionPoints, hasFoodDistributionPointsSheet } =
			await generateAndParse();

		// the sample holds a normal shelter plus the CR-252 external example
		expect(shelters).toHaveLength(2);
		expect(shelters[0].cells[H.name]).toBeTruthy();
		expect(shelters[0].cells[H.capacity]).toBeTruthy();
		// A column on a non-main 1:1 sheet — proves the merge still joins on ลำดับที่.
		expect(shelters[0].cells[H.toilets_male]).toBeTruthy();

		expect(zones.length).toBeGreaterThan(0);
		expect(zones[0].cells[H.zone_code]).toBeTruthy();
		expect(zones[0].cells[H.zone_capacity]).toBeTruthy();
		expect(hasFoodDistributionPointsSheet).toBe(true);
		expect(foodDistributionPoints).toHaveLength(1);
		expect(foodDistributionPoints[0].cells[H.food_point_name]).toBeTruthy();
	});

	it('joins zone rows through the "รหัสศูนย์พักพิง" column', async () => {
		const { shelters, zones } = await generateAndParse();

		expect(zones[0].cells[H.zone_shelter_ref]).toBe('1');
		// The zone sheet no longer carries the 1:1 sheets' own header.
		expect(zones[0].cells[H.ref]).toBeUndefined();
		expect(zones.every((z) => z.ref === shelters[0].ref)).toBe(true);
	});

	it('still joins zones from a workbook using the old "ลำดับที่" zone header', async () => {
		const ExcelJS = (await import('exceljs')).default;
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(
			await (await buildShelterTemplateBlob(MASTERS, { withSample: true })).arrayBuffer()
		);
		wb.getWorksheet(ZONE_SHEET_NAME)!.getCell(1, 1).value = H.ref;

		const legacy = new File([await wb.xlsx.writeBuffer()], 'legacy.xlsx');
		const { zones } = await parseShelterWorkbook(legacy);

		expect(zones.length).toBeGreaterThan(0);
		expect(zones[0].ref).toBe('1');
		expect(zones[0].cells[H.zone_code]).toBeTruthy();
	});
});

describe('external columns in the template (CR-252)', () => {
	it('adds both headers to the main sheet and an external sample row', async () => {
		const { shelters } = await generateAndParse();
		expect(shelters[0].cells[H.is_external] ?? '').toBe('');
		expect(shelters[1].cells[H.is_external]).toBe('ใช่');
		expect(shelters[1].cells[H.external_url]).toMatch(/^https:\/\//);
	});

	it('lists the ใช่/ไม่ใช่ dropdown and documents the rule on the README sheet', async () => {
		const ExcelJS = (await import('exceljs')).default;
		const wb = new ExcelJS.Workbook();
		await wb.xlsx.load(await (await buildShelterTemplateBlob(MASTERS)).arrayBuffer());
		const readme = wb.getWorksheet('คำแนะนำ')!;
		const texts: string[] = [];
		readme.eachRow((row) => texts.push(String(row.getCell(2).value ?? '')));
		expect(texts.some((t) => t.includes(H.is_external))).toBe(true);
		expect(texts).toContain(H.external_url);
		const main = wb.worksheets.find((w) => w.name !== 'lists' && w.name !== 'คำแนะนำ')!;
		const headers = main.getRow(1).values as unknown[];
		const col = headers.findIndex((v) => String(v).startsWith(H.is_external));
		expect(main.getCell(2, col).dataValidation?.type).toBe('list');
	});
});
