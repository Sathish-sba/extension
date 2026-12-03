const test = require('node:test');
const assert = require('node:assert/strict');
const {
    appendFindingToSpreadsheet,
    getNextFindingId,
    normalizeFindingXlsxStrings,
    verifyFindingRow
} = require('../spreadsheet');

const finding = {
    findingId: 'F-101',
    journeyId: 'J-42',
    url: 'https://example.com/page?a=1&b=2',
    pageStep: 1,
    scope: 'Single Page / Flow',
    patternCategory: 'False Urgency',
    screenshotFilename: 'F-101.jpg',
    rawObservation: 'A timer is displayed beside the purchase button.'
};

test('appends a finding to the first data row of an empty Odoo-native spreadsheet', () => {
    const workbook = { sheets: [{ id: 'sheet1', name: 'Findings', cells: {} }] };

    const row = appendFindingToSpreadsheet(workbook, finding);

    assert.equal(row, 5);
    assert.equal(workbook.sheets[0].cells.A5, finding.findingId);
    assert.equal(workbook.sheets[0].cells.B5, finding.journeyId);
    assert.equal(workbook.sheets[0].cells.C5, finding.url);
    assert.equal(workbook.sheets[0].cells.D5, '1');
    assert.equal(workbook.sheets[0].cells.E5, finding.scope);
    assert.equal(workbook.sheets[0].cells.F5, finding.patternCategory);
    assert.equal(workbook.sheets[0].cells.G5, undefined);
    assert.equal(workbook.sheets[0].cells.H5, undefined);
    assert.equal(workbook.sheets[0].cells.I5, undefined);
    assert.equal(workbook.sheets[0].cells.L5, undefined);
    assert.equal(workbook.sheets[0].cells.M5, finding.screenshotFilename);
    assert.equal(workbook.sheets[0].cells.N5, finding.rawObservation);
});

test('suggests the next Finding ID after the highest existing ID', () => {
    const workbook = {
        sheets: [{
            id: 'sheet1',
            name: 'Findings',
            cells: { A1: 'F-101', A2: 'F-103', A3: 'Other ID' }
        }]
    };

    assert.equal(getNextFindingId(workbook), 'F-104');
});

test('starts Finding IDs at F-101 when no IDs exist', () => {
    const workbook = { sheets: [{ id: 'sheet1', name: 'Findings', cells: {} }] };

    assert.equal(getNextFindingId(workbook), 'F-101');
});

test('starts data immediately below the Finding ID header', () => {
    const workbook = {
        sheets: [{
            id: 'sheet1',
            name: 'Findings',
            cells: {
                A4: 'Finding ID',
                B4: 'Journey ID',
                A6: 'F-102'
            }
        }]
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'sheet1');

    assert.equal(row, 5);
    assert.equal(workbook.sheets[0].cells.A5, finding.findingId);
    assert.equal(workbook.sheets[0].cells.A6, 'F-102');
});

test('finds the first completely empty row', () => {
    const workbook = {
        sheets: [{
            id: 'sheet1',
            name: 'Findings',
            cells: {
                A1: 'Existing 1',
                A2: 'Existing 2',
                B3: 'Remaining value',
                A4: 'Existing 4',
                A6: 'Existing 6'
            }
        }]
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'sheet1');

    assert.equal(row, 5);
    assert.equal(workbook.sheets[0].cells.A5, finding.findingId);
    assert.equal(workbook.sheets[0].cells.B3, 'Remaining value');
    assert.equal(workbook.sheets[0].cells.A6, 'Existing 6');
});

test('writes to the sheet selected by the Odoo spreadsheet URL', () => {
    const workbook = {
        sheets: [
            { id: 'sheet2', name: 'Archive', cells: {} },
            { id: 'sheet1', name: 'Testing', cells: {} }
        ]
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'sheet1');

    assert.equal(row, 5);
    assert.equal(workbook.sheets[0].cells.A5, undefined);
    assert.equal(workbook.sheets[1].cells.A5, finding.findingId);
});

test('repairs cells written in the old object format without losing their values', () => {
    const workbook = {
        sheets: [{
            id: 'sheet1',
            name: 'Findings',
            cells: {
                A5: { content: 'Existing finding' },
                B5: { content: 'J-previous' },
                F5: { content: 'Previous category' }
            }
        }]
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'sheet1');

    assert.equal(row, 6);
    assert.equal(workbook.sheets[0].cells.A6, finding.findingId);
    assert.equal(workbook.sheets[0].cells.A5, 'Existing finding');
    assert.equal(workbook.sheets[0].cells.B5, 'J-previous');
    assert.equal(workbook.sheets[0].cells.F5, 'Previous category');
});

test('updates the named worksheet in an Excel-backed Odoo spreadsheet', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="1" uniqueCount="1"><si><t>not this sheet</t></si></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Other" sheetId="1" r:id="rId1"/><sheet name="Findings Register" sheetId="2" r:id="rId2"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="5"><c r="A5"><v>not this sheet</v></c></row></sheetData></worksheet>',
        'xl/worksheets/sheet2.xml': '<worksheet><dimension ref="A1:G5"/><sheetData><row r="5"><c r="A5" t="inlineStr"><is><t>Existing finding</t></is></c></row></sheetData></worksheet>'
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'Findings Register');

    assert.equal(row, 6);
    assert.match(workbook['xl/worksheets/sheet2.xml'], /<c r="B6"[^>]*t="s"><v>\d+<\/v><\/c>/);
    assert.match(workbook['xl/worksheets/sheet2.xml'], /<c r="M6"[^>]*t="s"><v>\d+<\/v><\/c>/);
    assert.match(workbook['xl/worksheets/sheet2.xml'], /<c r="N6"[^>]*t="s"><v>\d+<\/v><\/c>/);
    assert.match(workbook['xl/sharedStrings.xml'], /https:\/\/example\.com\/page\?a=1&amp;b=2/);
    assert.match(workbook['xl/sharedStrings.xml'], /False Urgency/);
    assert.match(workbook['xl/sharedStrings.xml'], /A timer is displayed beside the purchase button\./);
    assert.doesNotMatch(workbook['xl/worksheets/sheet2.xml'], /r="G6"|r="H6"/);
    assert.match(workbook['xl/worksheets/sheet2.xml'], /<dimension ref="A1:N6"\/>/);
    assert.doesNotThrow(() => verifyFindingRow(workbook, finding, row, 'Findings Register'));
    assert.doesNotMatch(workbook['xl/worksheets/sheet1.xml'], /A6/);
});

test('continues Finding IDs when a previous misaligned write put the ID outside column A', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="0" uniqueCount="0"></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Findings Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="6"><c r="K6" t="inlineStr"><is><t>F-108</t></is></c></row></sheetData></worksheet>'
    };

    assert.equal(getNextFindingId(workbook, 'Findings Register'), 'F-109');
});

test('normalizes previously written inline-string finding cells for Odoo rendering', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="0" uniqueCount="0"></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Findings Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="5"><c r="A5" t="inlineStr"><is><t>F-101</t></is></c><c r="B5" t="inlineStr"><is><t>J-42</t></is></c><c r="M5" t="inlineStr"><is><t>F-101.jpg</t></is></c><c r="N5" t="inlineStr"><is><t>Observation</t></is></c></row></sheetData></worksheet>'
    };

    const normalizedCount = normalizeFindingXlsxStrings(workbook, 'Findings Register');

    assert.equal(normalizedCount, 4);
    assert.match(workbook['xl/worksheets/sheet1.xml'], /<c r="A5"[^>]*t="s"><v>\d+<\/v><\/c>/);
    assert.match(workbook['xl/sharedStrings.xml'], /<t xml:space="preserve">F-101<\/t>/);
    assert.equal(workbook['xl/sharedStrings.xml'].match(/count="(\d+)"/)[1], '4');
    assert.equal(workbook['xl/sharedStrings.xml'].match(/uniqueCount="(\d+)"/)[1], '4');
    assert.equal(getNextFindingId(workbook, 'Findings Register'), 'F-102');
});

test('uses row 5 when its column A formula has no displayed value', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="0" uniqueCount="0"></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Findings Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="5"><c r="A5"><f>IF(1=1,"","")</f><v></v></c></row></sheetData></worksheet>'
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'Findings Register');

    assert.equal(row, 5);
    assert.match(workbook['xl/worksheets/sheet1.xml'], /<c r="A5"[^>]*t="s"><v>\d+<\/v><\/c>/);
});

test('skips row 5 when its formula has a cached displayed value', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="0" uniqueCount="0"></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Findings Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="5"><c r="A5"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>'
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'Findings Register');

    assert.equal(row, 6);
});

test('uses the first row when it has styled empty cells and later rows have data', () => {
    const workbook = {
        '[Content_Types].xml': '<Types/>',
        'xl/sharedStrings.xml': '<sst count="0" uniqueCount="0"></sst>',
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Findings Register" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="5"><c r="A5" s="13"/><c r="B5" s="13"/><c r="C5" s="13"/></row><row r="201"><c r="A201" s="13" t="inlineStr"><is><t>Existing finding</t></is></c></row></sheetData></worksheet>'
    };

    const row = appendFindingToSpreadsheet(workbook, finding, 'Findings Register');

    assert.equal(row, 5);
    assert.match(workbook['xl/worksheets/sheet1.xml'], /<c r="A5"[^>]*t="s"><v>\d+<\/v><\/c>/);
    assert.match(workbook['xl/worksheets/sheet1.xml'], /<c r="A201"[^>]*>[\s\S]*?Existing finding/);
});
