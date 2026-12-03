require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const {
    appendFindingToSpreadsheet,
    getNextFindingId,
    normalizeFindingXlsxStrings,
    verifyFindingRow,
    DATA_START_ROW
} = require('./spreadsheet');

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

const ODOO_URL = process.env.ODOO_URL.trim();
const db = process.env.ODOO_DB.trim();
const username = process.env.ODOO_USERNAME.trim();
const password = process.env.ODOO_API_KEY.trim();
let uid = null;

async function odooRequest(service, method, args) {
    const payload = { jsonrpc: "2.0", method: "call", params: { service, method, args } };
    try {
        const response = await axios.post(`${ODOO_URL}/jsonrpc`, payload, {
            headers: { 'Content-Type': 'application/json' },
            maxBodyLength: Infinity,
            maxContentLength: Infinity
        });
        if (response.data.error) {
            const rpcError = response.data.error;
            const rpcData = rpcError.data || {};
            const error = new Error(rpcData.message || rpcError.message || "Odoo API Error");
            error.odooDebug = rpcData.debug;
            throw error;
        }
        return response.data.result;
    } catch (err) {
        if (err.response) throw new Error(`Odoo HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}`);
        throw err;
    }
}

async function authenticateOdoo() {
    try {
        const result = await odooRequest("common", "authenticate", [db, username, password, {}]);
        if (!result) throw new Error("Invalid credentials");
        uid = result;
        console.log(`✅ Authenticated with Odoo. UID: ${uid}`);
    } catch (error) {
        console.error("❌ Authentication failed:", error.message);
        process.exit(1);
    }
}

async function executeOdoo(model, method, args, kwargs = {}) {
    if (!uid) throw new Error("Not authenticated yet.");
    return await odooRequest("object", "execute_kw", [db, uid, password, model, method, args, kwargs]);
}

function resolveKnowledgeArticleId() {
    const configuredValue = (process.env.KNOWLEDGE_ARTICLE_URL || process.env.KNOWLEDGE_ARTICLE_ID || '').trim();
    if (/^\d+$/.test(configuredValue)) {
        const id = Number(configuredValue);
        if (Number.isSafeInteger(id) && id > 0) return id;
        throw new Error("KNOWLEDGE_ARTICLE_ID must be a positive numeric record ID.");
    }

    let knowledgeUrl;
    try {
        knowledgeUrl = new URL(configuredValue);
    } catch {
        throw new Error("Set KNOWLEDGE_ARTICLE_URL to the Odoo Knowledge article link, or KNOWLEDGE_ARTICLE_ID to its numeric record ID.");
    }

    if (knowledgeUrl.origin !== new URL(ODOO_URL).origin) {
        throw new Error("KNOWLEDGE_ARTICLE_URL must use the configured ODOO_URL host.");
    }

    const match = knowledgeUrl.pathname.match(/\/odoo\/knowledge\/(\d+)\/?$/);
    if (!match) {
        throw new Error("KNOWLEDGE_ARTICLE_URL must use the /odoo/knowledge/<id> route.");
    }

    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("KNOWLEDGE_ARTICLE_URL does not contain a valid Knowledge article record ID.");
    }
    return id;
}

async function resolveSpreadsheetId() {
    const configuredValue = (process.env.SPREADSHEET_URL || process.env.SPREADSHEET_ID || '').trim();
    if (/^\d+$/.test(configuredValue)) {
        const id = Number(configuredValue);
        if (Number.isSafeInteger(id) && id > 0) return id;
        throw new Error("SPREADSHEET_ID must be a positive numeric record ID.");
    }

    let spreadsheetUrl;
    try {
        spreadsheetUrl = new URL(configuredValue);
    } catch {
        throw new Error("Set SPREADSHEET_URL to the Odoo document link, or SPREADSHEET_ID to its numeric record ID.");
    }

    if (spreadsheetUrl.origin !== new URL(ODOO_URL).origin) {
        throw new Error("SPREADSHEET_URL must use the configured ODOO_URL host.");
    }

    const spreadsheetRouteMatch = spreadsheetUrl.pathname.match(/\/odoo\/documents\/spreadsheet\/(\d+)\/?$/);
    if (spreadsheetRouteMatch) {
        const id = Number(spreadsheetRouteMatch[1]);
        if (Number.isSafeInteger(id) && id > 0) return id;
        throw new Error("SPREADSHEET_URL does not contain a valid spreadsheet record ID.");
    }

    const match = spreadsheetUrl.pathname.match(/\/odoo\/documents\/([^/]+)\/?$/);
    if (!match) {
        throw new Error("SPREADSHEET_URL must be an Odoo spreadsheet link or /odoo/documents/<token> link.");
    }

    const accessToken = decodeURIComponent(match[1]);
    const tokenSeparator = accessToken.lastIndexOf('o');
    if (tokenSeparator <= 0) {
        throw new Error("SPREADSHEET_URL does not contain a valid Odoo document token.");
    }

    const encodedId = accessToken.slice(tokenSeparator + 1);
    if (!/^[0-9a-f]+$/i.test(encodedId)) {
        throw new Error("SPREADSHEET_URL does not contain a valid Odoo document ID.");
    }

    const id = Number.parseInt(encodedId, 16);
    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("SPREADSHEET_URL does not contain a valid Odoo document ID.");
    }

    const documents = await executeOdoo('documents.document', 'read', [[id]], { fields: ['document_token'] });
    if (!Array.isArray(documents) || !documents[0] || documents[0].document_token !== accessToken.slice(0, tokenSeparator)) {
        throw new Error("SPREADSHEET_URL does not match an accessible Odoo document.");
    }
    return id;
}

function parseImageData(imageData) {
    if (typeof imageData !== 'string') {
        throw new Error("Image data must be a base64 string.");
    }

    const dataUrlMatch = imageData.match(/^data:(image\/(?:jpeg|png|webp));base64,(.*)$/is);
    const mimetype = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : 'image/jpeg';
    const rawBase64 = dataUrlMatch ? dataUrlMatch[2] : imageData;

    if (!rawBase64 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(rawBase64)) {
        throw new Error("Image data is empty or is not valid base64.");
    }

    const imageBuffer = Buffer.from(rawBase64, 'base64');
    if (!imageBuffer.length || imageBuffer.toString('base64') !== rawBase64) {
        throw new Error("Image data is empty or is not valid base64.");
    }

    return {
        base64: imageBuffer.toString('base64'),
        mimetype,
        extension: mimetype === 'image/jpeg' ? 'jpg' : mimetype.slice('image/'.length)
    };
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getRequestedSheetName() {
    const spreadsheetConfig = process.env.SPREADSHEET_URL || process.env.SPREADSHEET_ID || '';
    return /^https?:\/\//i.test(spreadsheetConfig)
        ? new URL(spreadsheetConfig).searchParams.get('sid')
        : null;
}

app.get('/next-finding-id', async (req, res) => {
    let stage = 'resolving spreadsheet';
    try {
        res.set('Cache-Control', 'no-store');
        const spreadsheetId = await resolveSpreadsheetId();
        stage = 'reading spreadsheet';
        const spreadsheet = await executeOdoo('documents.document', 'read', [[spreadsheetId]], { fields: ['spreadsheet_data'] });
        if (!spreadsheet || !spreadsheet[0] || !spreadsheet[0].spreadsheet_data) {
            throw new Error('Could not find spreadsheet data.');
        }

        stage = 'parsing spreadsheet data';
        const spreadsheetJson = JSON.parse(spreadsheet[0].spreadsheet_data);
        const findingId = getNextFindingId(spreadsheetJson, getRequestedSheetName());
        res.json({ findingId });
    } catch (error) {
        console.error(`❌ Error while ${stage}:`, error.message);
        if (error.odooDebug) console.error('Odoo traceback:\n', error.odooDebug);
        res.status(500).json({ error: `Failed while ${stage}: ${error.message}` });
    }
});

app.post('/save-finding', async (req, res) => {
    let stage = 'validating finding';
    try {
        const { journeyId, scope, patternCategory, pageStep, rawObservation, imageBase64, url } = req.body || {};
        const cleanJourneyId = typeof journeyId === 'string' ? journeyId.trim() : '';
        const cleanPatternCategory = typeof patternCategory === 'string' ? patternCategory.trim() : '';
        const cleanRawObservation = typeof rawObservation === 'string' ? rawObservation.trim() : '';
        const cleanUrl = typeof url === 'string' ? url.trim() : '';
        const parsedPageStep = pageStep === undefined || pageStep === '' ? NaN : Number(pageStep);
        const missingFields = [];

        if (!cleanJourneyId) missingFields.push('Journey ID');
        if (!Number.isInteger(parsedPageStep) || parsedPageStep < 1) missingFields.push('valid Page / Step');
        if (typeof scope !== 'string' || !scope.trim()) missingFields.push('Scope');
        if (!cleanPatternCategory) missingFields.push('Pattern Category');
        if (!cleanRawObservation) missingFields.push('Raw Factual Observation');
        if (!cleanUrl) missingFields.push('Page URL');
        if (!imageBase64) missingFields.push('Screenshot');
        if (missingFields.length) {
            return res.status(400).json({ error: `Complete all required fields: ${missingFields.join(', ')}.` });
        }

        if (!['Single Page / Flow', 'Site-Wide / Template'].includes(scope.trim())) {
            return res.status(400).json({ error: 'Scope must be Single Page / Flow or Site-Wide / Template.' });
        }
        let parsedUrl;
        try {
            parsedUrl = new URL(cleanUrl);
        } catch {
            return res.status(400).json({ error: 'Page URL must be a valid HTTP or HTTPS URL.' });
        }
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            return res.status(400).json({ error: 'Page URL must be a valid HTTP or HTTPS URL.' });
        }

        console.log(`Saving finding for journey ${cleanJourneyId}...`);

        // --- 1. VALIDATE IMAGE & READ SPREADSHEET ---
        const image = parseImageData(imageBase64);
        stage = 'resolving spreadsheet';
        const spreadsheetId = await resolveSpreadsheetId();
        stage = 'reading spreadsheet';
        const spreadsheet = await executeOdoo('documents.document', 'read', [[spreadsheetId]], { fields: ['spreadsheet_data'] });
        
        if (!spreadsheet || !spreadsheet[0] || !spreadsheet[0].spreadsheet_data) {
            throw new Error("Could not find spreadsheet data.");
        }

        stage = 'parsing spreadsheet data';
        const spreadsheetJson = JSON.parse(spreadsheet[0].spreadsheet_data);
        const requestedSheetName = getRequestedSheetName();
        const normalizedCellCount = normalizeFindingXlsxStrings(spreadsheetJson, requestedSheetName);
        if (normalizedCellCount > 0) {
            console.log(`Normalized ${normalizedCellCount} existing finding cells for Odoo.`);
        }
        const findingId = getNextFindingId(spreadsheetJson, requestedSheetName);
        const screenshotFilename = `${findingId}.${image.extension}`;
        const spreadsheetFinding = {
            findingId,
            journeyId: cleanJourneyId,
            url: cleanUrl,
            pageStep: parsedPageStep,
            scope: scope.trim(),
            patternCategory: cleanPatternCategory,
            screenshotFilename,
            rawObservation: cleanRawObservation
        };
        const nextRowIndex = appendFindingToSpreadsheet(spreadsheetJson, spreadsheetFinding, requestedSheetName);
        if (nextRowIndex < DATA_START_ROW) {
            throw new Error(`Refusing to write finding data above row ${DATA_START_ROW}.`);
        }
        console.log(`Writing ${findingId} to spreadsheet ${spreadsheetId}, worksheet ${requestedSheetName || 'default'}, row ${nextRowIndex}.`);

        stage = 'reading Knowledge article';
        const knowledgeArticleId = resolveKnowledgeArticleId();
        const article = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
        if (!Array.isArray(article) || !article[0]) {
            throw new Error("Could not find the configured Knowledge article.");
        }

        // --- 2. CREATE IMAGE & ADD FINDING TO KNOWLEDGE ---
        stage = 'creating image attachment';
        const attachmentId = await executeOdoo('ir.attachment', 'create', [{
            name: screenshotFilename,
            raw: image.base64,
            mimetype: image.mimetype,
            res_model: 'knowledge.article',
            res_id: knowledgeArticleId
        }]);
        
        console.log(`✅ Image saved to Knowledge. Attachment ID: ${attachmentId}`);

        stage = 'embedding finding in Knowledge article';
        const attachmentTokens = await executeOdoo('ir.attachment', 'generate_access_token', [[attachmentId]]);
        if (!Array.isArray(attachmentTokens) || !attachmentTokens[0]) {
            throw new Error("Could not generate an access token for the screenshot.");
        }
        const imageUrl = `/web/image/${attachmentId}?access_token=${encodeURIComponent(attachmentTokens[0])}`;
        const category = cleanPatternCategory;
        const knowledgeEntry = `<h3>${escapeHtml(findingId)}</h3><p>Category: ${escapeHtml(category)}</p><p><img src="${imageUrl}" alt="Screenshot for ${escapeHtml(findingId)}" class="img img-fluid"/></p>`;
        await executeOdoo('knowledge.article', 'write', [[knowledgeArticleId], {
            body: `${article[0].body || ''}${knowledgeEntry}`
        }]);

        stage = 'verifying Knowledge article update';
        const savedArticle = await executeOdoo('knowledge.article', 'read', [[knowledgeArticleId]], { fields: ['body'] });
        const savedArticleBody = Array.isArray(savedArticle) && savedArticle[0] ? savedArticle[0].body : null;
        if (typeof savedArticleBody !== 'string' || !savedArticleBody.includes(findingId) || !savedArticleBody.includes(imageUrl)) {
            throw new Error("Odoo did not return the finding content saved to the Knowledge article.");
        }

        stage = 'writing spreadsheet';
        const spreadsheetData = JSON.stringify(spreadsheetJson);
        await executeOdoo('documents.document', 'write', [[spreadsheetId], {
            spreadsheet_data: spreadsheetData
        }]);

        stage = 'verifying spreadsheet write';
        const savedSpreadsheet = await executeOdoo('documents.document', 'read', [[spreadsheetId]], { fields: ['spreadsheet_data'] });
        if (!Array.isArray(savedSpreadsheet) || !savedSpreadsheet[0] || savedSpreadsheet[0].spreadsheet_data !== spreadsheetData) {
            throw new Error("Odoo did not return the saved spreadsheet data.");
        }

        const savedWorkbook = JSON.parse(savedSpreadsheet[0].spreadsheet_data);
        verifyFindingRow(savedWorkbook, spreadsheetFinding, nextRowIndex, requestedSheetName);

        console.log(`✅ Verified spreadsheet ${spreadsheetId}, worksheet ${requestedSheetName || 'default'}, row ${nextRowIndex} (Finding ID: ${findingId}).`);
        
        res.json({
            success: true,
            attachmentId,
            findingId,
            screenshotFilename,
            spreadsheetId,
            worksheet: requestedSheetName,
            row: nextRowIndex
        });

    } catch (error) {
        console.error(`❌ Error while ${stage}:`, error.message);
        if (error.odooDebug) console.error("Odoo traceback:\n", error.odooDebug);
        res.status(500).json({ error: `Failed while ${stage}: ${error.message}` });
    }
});

authenticateOdoo().then(() => {
    app.listen(5000, () => console.log('🚀 LucidFlow Backend running on http://localhost:5000'));
});