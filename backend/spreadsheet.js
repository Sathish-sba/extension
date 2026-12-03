const path = require('path').posix;

const ROW_COLUMNS = [
    'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
    'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'
];
const FINDING_COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F', 'M', 'N'];
const DATA_START_ROW = 5;

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function xmlAttribute(element, name) {
    const attribute = escapeRegExp(name);
    const match = element.match(new RegExp(`(?:^|\\s)${attribute}=(["'])(.*?)\\1`));
    return match ? match[2] : null;
}

function decodeXmlAttribute(value) {
    return value
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

function escapeXmlText(value) {
    return String(value)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function cellPattern(reference) {
    return new RegExp(`<c\\b(?=[^>]*\\br=(["'])${escapeRegExp(reference)}\\1)[^>]*?(?:\\/\\s*>|>[\\s\\S]*?<\\/c>)`);
}

function cellHasContent(cell) {
    if (!cell || /\/\s*>$/.test(cell)) return false;

    const value = cell.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
    if (value && value[1].trim()) return true;

    const inlineText = cell.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
    return Boolean(inlineText && inlineText[1].trim());
}

function findCell(xml, reference) {
    const match = xml.match(cellPattern(reference));
    return match ? match[0] : null;
}

function findNextRow(sheetXml, startRow) {
    let row = startRow;
    while (ROW_COLUMNS.some(column => cellHasContent(findCell(sheetXml, `${column}${row}`)))) {
        row += 1;
        if (row > 1048576) {
            throw new Error('The worksheet has no available rows.');
        }
    }
    return row;
}

function columnNumber(column) {
    return column.split('').reduce((number, character) => (
        number * 26 + character.charCodeAt(0) - 64
    ), 0);
}

function cellXml(reference, value, style) {
    const styleAttribute = style ? ` s="${style}"` : '';
    if (value === '') return `<c r="${reference}"${styleAttribute}/>`;
    return `<c r="${reference}"${styleAttribute} t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(value)}</t></is></c>`;
}

function sharedStringCellXml(reference, index, style) {
    const styleAttribute = style ? ` s="${style}"` : '';
    return `<c r="${reference}"${styleAttribute} t="s"><v>${index}</v></c>`;
}

function sharedStringIndex(workbookFiles, value) {
    const sharedStrings = getSharedStrings(workbookFiles);
    const existingIndex = sharedStrings.indexOf(value);
    if (existingIndex !== -1) return existingIndex;

    const xml = workbookFiles['xl/sharedStrings.xml'];
    if (typeof xml !== 'string' || !/<\/sst>/.test(xml)) {
        throw new Error('The Excel workbook is missing its shared strings table.');
    }

    const index = sharedStrings.length;
    const newString = `<si><t xml:space="preserve">${escapeXmlText(value)}</t></si>`;
    workbookFiles['xl/sharedStrings.xml'] = xml.replace('</sst>', `${newString}</sst>`);
    return index;
}

function updateSharedStringCounts(workbookFiles) {
    const sharedStringsXml = workbookFiles['xl/sharedStrings.xml'];
    if (typeof sharedStringsXml !== 'string') return;

    let referenceCount = 0;
    for (const [filePath, xml] of Object.entries(workbookFiles)) {
        if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(filePath) || typeof xml !== 'string') continue;
        referenceCount += [...xml.matchAll(/<c\b(?=[^>]*\bt=(["'])s\1)[^>]*>/g)].length;
    }

    const uniqueCount = [...sharedStringsXml.matchAll(/<si\b[^>]*>/g)].length;
    let updated = sharedStringsXml.replace(/\bcount=(["'])\d+\1/, `count="${referenceCount}"`);
    updated = updated.replace(/\buniqueCount=(["'])\d+\1/, `uniqueCount="${uniqueCount}"`);
    workbookFiles['xl/sharedStrings.xml'] = updated;
}

function normalizeFindingXlsxStrings(workbookFiles, requestedSheetName) {
    if (!workbookFiles || !workbookFiles['[Content_Types].xml']) return 0;

    const filePath = worksheetPath(workbookFiles, requestedSheetName);
    const sheetXml = workbookFiles[filePath];
    const sheetData = sheetXml.match(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/);
    if (!sheetData) throw new Error('The selected worksheet has no sheet data section.');

    let normalizedCount = 0;
    const updatedSheetData = sheetData[1].replace(
        /<c\b[^>]*(?:\/\s*>|>[\s\S]*?<\/c>)/g,
        cell => {
            const reference = xmlAttribute(cell, 'r') || '';
            const address = reference.match(/^([A-Z]+)(\d+)$/);
            if (
                !address ||
                !FINDING_COLUMNS.includes(address[1]) ||
                Number(address[2]) < DATA_START_ROW ||
                xmlAttribute(cell, 't') !== 'inlineStr'
            ) {
                return cell;
            }

            const inlineText = cell.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
            const value = inlineText
                ? [...inlineText[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
                    .map(match => decodeXmlAttribute(match[1]))
                    .join('')
                : '';
            if (!value) return cell;

            const style = xmlAttribute(cell, 's');
            normalizedCount += 1;
            return sharedStringCellXml(reference, sharedStringIndex(workbookFiles, value), style);
        }
    );

    if (normalizedCount > 0) {
        workbookFiles[filePath] = sheetXml.replace(
            sheetData[0],
            sheetData[0].replace(sheetData[1], updatedSheetData)
        );
        updateSharedStringCounts(workbookFiles);
    }
    return normalizedCount;
}

function nativeCellHasContent(cell) {
    const content = typeof cell === 'string'
        ? cell
        : cell && typeof cell === 'object' && !Array.isArray(cell)
            ? cell.content
            : '';
    return content !== undefined && content !== null && String(content).length > 0;
}

function insertCell(rowContent, reference, newCell) {
    const existing = cellPattern(reference);
    if (existing.test(rowContent)) {
        return rowContent.replace(existing, newCell);
    }

    const targetColumn = columnNumber(reference.match(/^[A-Z]+/)[0]);
    const cells = /<c\b[^>]*(?:\/\s*>|>[\s\S]*?<\/c>)/g;
    let match;
    while ((match = cells.exec(rowContent))) {
        const existingReference = xmlAttribute(match[0], 'r');
        if (!existingReference) continue;
        const existingColumn = columnNumber(existingReference.match(/^[A-Z]+/)[0]);
        if (existingColumn > targetColumn) {
            return rowContent.slice(0, match.index) + newCell + rowContent.slice(match.index);
        }
    }
    return rowContent + newCell;
}

function getSharedStrings(workbookFiles) {
    const sharedStringsXml = workbookFiles['xl/sharedStrings.xml'];
    if (typeof sharedStringsXml !== 'string') return [];
    return [...sharedStringsXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match => {
        const text = [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
            .map(item => item[1])
            .join('');
        return decodeXmlAttribute(text);
    });
}

function findingIdFromXlsxCell(cell, sharedStrings) {
    const type = xmlAttribute(cell, 't');
    const inlineText = cell.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
    if (inlineText) {
        const text = [...inlineText[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
            .map(match => match[1])
            .join('');
        return decodeXmlAttribute(text);
    }

    const value = cell.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
    if (!value) return '';
    if (type === 's') return sharedStrings[Number(value[1])] || '';
    return decodeXmlAttribute(value[1]);
}

function spreadsheetCellValue(workbook, reference, requestedSheetName) {
    if (workbook && Array.isArray(workbook.sheets) && workbook.sheets.length > 0) {
        const sheet = requestedSheetName
            ? workbook.sheets.find(candidate => candidate && (
                candidate.id === requestedSheetName || candidate.name === requestedSheetName
            ))
            : workbook.sheets[0];
        if (!sheet) {
            throw new Error(`Worksheet "${requestedSheetName}" was not found.`);
        }
        const cell = sheet.cells && sheet.cells[reference];
        return typeof cell === 'string'
            ? cell
            : cell && typeof cell === 'object' && typeof cell.content === 'string'
                ? cell.content
                : undefined;
    }

    if (workbook && workbook['[Content_Types].xml']) {
        const sheetXml = workbook[worksheetPath(workbook, requestedSheetName)];
        const cell = findCell(sheetXml, reference);
        if (!cell) return undefined;
        const type = xmlAttribute(cell, 't');
        const inlineText = cell.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
        if (inlineText) {
            return [...inlineText[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
                .map(match => decodeXmlAttribute(match[1]))
                .join('');
        }
        const value = cell.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        if (!value) return undefined;
        if (type === 's') {
            return getSharedStrings(workbook)[Number(value[1])] || '';
        }
        return decodeXmlAttribute(value[1]);
    }

    throw new Error('The configured document is neither an Odoo spreadsheet nor a supported Excel workbook.');
}

function verifyFindingRow(workbook, finding, rowNumber, requestedSheetName) {
    const expectedCells = {
        A: finding.findingId,
        B: finding.journeyId,
        C: finding.url,
        D: finding.pageStep,
        E: finding.scope,
        F: finding.patternCategory,
        M: finding.screenshotFilename,
        N: finding.rawObservation
    };

    for (const [column, value] of Object.entries(expectedCells)) {
        const expected = value == null ? '' : String(value);
        const actual = spreadsheetCellValue(workbook, `${column}${rowNumber}`, requestedSheetName) || '';
        if (actual !== expected) {
            throw new Error(`Spreadsheet value verification failed at ${column}${rowNumber}.`);
        }
    }
}

function getNextFindingId(workbook, requestedSheetName) {
    const usedIds = new Set();
    const recordUsedId = content => {
        const match = typeof content === 'string' && content.trim().match(/^F-(\d+)$/i);
        if (!match) return;
        const numericId = Number(match[1]);
        if (Number.isSafeInteger(numericId)) usedIds.add(numericId);
    };

    if (workbook && Array.isArray(workbook.sheets) && workbook.sheets.length > 0) {
        for (const sheet of workbook.sheets) {
            if (!sheet || !sheet.cells || typeof sheet.cells !== 'object') continue;
            for (const cell of Object.values(sheet.cells)) {
                const content = typeof cell === 'string'
                    ? cell
                    : cell && typeof cell === 'object'
                        ? cell.content
                        : '';
                recordUsedId(content);
            }
        }
    } else if (workbook && workbook['[Content_Types].xml']) {
        const filePath = worksheetPath(workbook, requestedSheetName);
        const sheetXml = workbook[filePath];
        const sharedStrings = getSharedStrings(workbook);
        const cells = /<c\b[^>]*(?:\/\s*>|>[\s\S]*?<\/c>)/g;
        let cell;
        while ((cell = cells.exec(sheetXml))) {
            recordUsedId(findingIdFromXlsxCell(cell[0], sharedStrings));
        }
    } else {
        throw new Error('The configured document is neither an Odoo spreadsheet nor a supported Excel workbook.');
    }

    let nextId = 101;
    for (const usedId of usedIds) {
        if (usedId >= nextId) nextId = usedId + 1;
    }
    while (usedIds.has(nextId)) nextId += 1;
    return `F-${nextId}`;
}

function updateRow(sheetData, rowNumber, values, workbookFiles) {
    const rowPattern = new RegExp(
        `<row\\b(?=[^>]*\\br=(["'])${rowNumber}\\1)[^>]*(?:\\/\\s*>|>[\\s\\S]*?<\\/row>)`
    );
    const existingRow = sheetData.match(rowPattern);
    let openingTag;
    let rowContent;

    if (existingRow) {
        const rowXml = existingRow[0];
        const openingEnd = rowXml.indexOf('>');
        openingTag = rowXml.slice(0, openingEnd + 1);
        if (/\/\s*>$/.test(openingTag)) {
            openingTag = openingTag.replace(/\/\s*>$/, '>');
            rowContent = '';
        } else {
            rowContent = rowXml.slice(openingEnd + 1, rowXml.lastIndexOf('</row>'));
        }
    } else {
        openingTag = `<row r="${rowNumber}">`;
        rowContent = '';
    }

    for (let index = 0; index < FINDING_COLUMNS.length; index += 1) {
        const column = FINDING_COLUMNS[index];
        const reference = `${column}${rowNumber}`;
        const oldCell = findCell(rowContent, reference) || findCell(sheetData, `${column}${rowNumber - 1}`);
        const style = oldCell && xmlAttribute(oldCell, 's');
        const value = values[index];
        const newCell = value === ''
            ? cellXml(reference, value, style)
            : sharedStringCellXml(reference, sharedStringIndex(workbookFiles, value), style);
        rowContent = insertCell(rowContent, reference, newCell);
    }

    const updatedRow = `${openingTag}${rowContent}</row>`;
    if (existingRow) return sheetData.replace(existingRow[0], updatedRow);

    const rows = /<row\b[^>]*\br=(["'])(\d+)\1[^>]*(?:\/\s*>|>[\s\S]*?<\/row>)/g;
    let match;
    while ((match = rows.exec(sheetData))) {
        if (Number(match[2]) > rowNumber) {
            return sheetData.slice(0, match.index) + updatedRow + sheetData.slice(match.index);
        }
    }
    return sheetData + updatedRow;
}

function updateDimension(sheetXml, rowNumber) {
    const dimension = sheetXml.match(/<dimension\b[^>]*\bref=(["'])([^"']+)\1[^>]*\/?>/);
    if (!dimension) return sheetXml;

    const endpoints = dimension[2].split(':');
    const start = endpoints[0];
    const end = endpoints[1] || start;
    const endCell = end.match(/^([A-Z]+)(\d+)$/);
    if (!endCell) return sheetXml;

    const endColumn = columnNumber(endCell[1]);
    const newEndColumn = endColumn >= columnNumber('N') ? endCell[1] : 'N';
    const newEndRow = Math.max(Number(endCell[2]), rowNumber);
    const newReference = `${start}:${newEndColumn}${newEndRow}`;
    const updatedDimension = dimension[0].replace(dimension[2], newReference);
    return sheetXml.replace(dimension[0], updatedDimension);
}

function worksheetPath(workbookFiles, requestedSheetName) {
    const workbookXml = workbookFiles['xl/workbook.xml'];
    const relationshipsXml = workbookFiles['xl/_rels/workbook.xml.rels'];
    if (typeof workbookXml !== 'string' || typeof relationshipsXml !== 'string') {
        throw new Error('The Excel workbook is missing its workbook or relationship metadata.');
    }

    const sheets = [...workbookXml.matchAll(/<sheet\b[^>]*\/?>/g)].map(match => match[0]);
    if (!sheets.length) throw new Error('The Excel workbook does not contain any worksheets.');

    const selectedSheet = requestedSheetName
        ? sheets.find(sheet => decodeXmlAttribute(xmlAttribute(sheet, 'name') || '') === requestedSheetName)
        : sheets[0];
    if (!selectedSheet) {
        const names = sheets.map(sheet => decodeXmlAttribute(xmlAttribute(sheet, 'name') || '')).join(', ');
        throw new Error(`Worksheet "${requestedSheetName}" was not found. Available worksheets: ${names || 'none'}.`);
    }

    const relationshipId = xmlAttribute(selectedSheet, 'r:id');
    const relationship = [...relationshipsXml.matchAll(/<Relationship\b[^>]*\/?>/g)]
        .map(match => match[0])
        .find(item => xmlAttribute(item, 'Id') === relationshipId);
    const target = relationship && xmlAttribute(relationship, 'Target');
    if (!target) throw new Error('The selected worksheet has no workbook relationship.');

    const filePath = target.startsWith('/')
        ? path.normalize(target.slice(1))
        : path.normalize(target.startsWith('xl/') ? target : path.join('xl', target));
    if (!filePath.startsWith('xl/')) throw new Error('The selected worksheet path is invalid.');
    if (typeof workbookFiles[filePath] !== 'string') {
        throw new Error('The selected worksheet XML is missing from the workbook data.');
    }
    return filePath;
}

function appendFindingToXlsx(workbookFiles, finding, requestedSheetName) {
    const filePath = worksheetPath(workbookFiles, requestedSheetName);
    const sheetXml = workbookFiles[filePath];
    const sheetData = sheetXml.match(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/);
    if (!sheetData) throw new Error('The selected worksheet has no sheet data section.');

    const rowNumber = findNextRow(sheetData[1], DATA_START_ROW);
    const values = [
        finding.findingId,
        finding.journeyId,
        finding.url,
        finding.pageStep,
        finding.scope,
        finding.patternCategory,
        finding.screenshotFilename,
        finding.rawObservation
    ].map(value => value == null ? '' : String(value));
    const updatedSheetData = updateRow(sheetData[1], rowNumber, values, workbookFiles);
    let updatedSheetXml = sheetXml.replace(sheetData[0], sheetData[0].replace(sheetData[1], updatedSheetData));
    updatedSheetXml = updateDimension(updatedSheetXml, rowNumber);
    workbookFiles[filePath] = updatedSheetXml;
    updateSharedStringCounts(workbookFiles);
    return rowNumber;
}

function appendFindingToSpreadsheet(workbook, finding, requestedSheetName) {
    if (workbook && Array.isArray(workbook.sheets) && workbook.sheets.length > 0) {
        const sheet = requestedSheetName
            ? workbook.sheets.find(candidate => candidate && (
                candidate.id === requestedSheetName || candidate.name === requestedSheetName
            ))
            : workbook.sheets[0];
        if (!sheet) {
            const availableSheets = workbook.sheets
                .filter(candidate => candidate && typeof candidate === 'object')
                .map(candidate => `${candidate.name || 'unnamed'} (${candidate.id || 'no id'})`)
                .join(', ');
            throw new Error(`Worksheet "${requestedSheetName}" was not found. Available worksheets: ${availableSheets || 'none'}.`);
        }
        if (!sheet || typeof sheet !== 'object') {
            throw new Error('The selected sheet in the configured spreadsheet is invalid.');
        }
        if (!sheet.cells || typeof sheet.cells !== 'object' || Array.isArray(sheet.cells)) {
            sheet.cells = {};
        }

        for (const [reference, cell] of Object.entries(sheet.cells)) {
            const match = reference.match(/^([A-J])([1-9]\d*)$/);
            if (
                match &&
                cell &&
                typeof cell === 'object' &&
                !Array.isArray(cell) &&
                typeof cell.content === 'string'
            ) {
                sheet.cells[reference] = cell.content;
            }
        }

        let rowNumber = DATA_START_ROW;
        while (true) {
            const rowHasContent = ROW_COLUMNS.some(column => (
                nativeCellHasContent(sheet.cells[`${column}${rowNumber}`])
            ));
            if (!rowHasContent) break;
            rowNumber += 1;
        }
        const values = [
            finding.findingId,
            finding.journeyId,
            finding.url,
            finding.pageStep,
            finding.scope,
            finding.patternCategory,
            finding.screenshotFilename,
            finding.rawObservation
        ];
        FINDING_COLUMNS.forEach((column, index) => {
            const reference = `${column}${rowNumber}`;
            if (values[index] === '') {
                delete sheet.cells[reference];
            } else {
                sheet.cells[reference] = String(values[index]);
            }
        });
        return rowNumber;
    }

    if (workbook && workbook['[Content_Types].xml']) {
        return appendFindingToXlsx(workbook, finding, requestedSheetName);
    }

    throw new Error('The configured document is neither an Odoo spreadsheet nor a supported Excel workbook.');
}

module.exports = {
    appendFindingToSpreadsheet,
    getNextFindingId,
    normalizeFindingXlsxStrings,
    verifyFindingRow,
    DATA_START_ROW
};
