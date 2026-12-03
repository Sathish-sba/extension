// Prevent multiple injections if the user clicks the icon twice
if (!window.hasLucidFlowInjected) {
    window.hasLucidFlowInjected = true;

    // Ask background to take screenshot
    chrome.runtime.sendMessage({ action: "captureTab" }, (response) => {
        if (!response || !response.image) {
            console.error("Could not capture a screenshot of the current tab.");
            window.hasLucidFlowInjected = false;
            return;
        }

        const bgImg = new Image();
        bgImg.src = response.image;

        bgImg.onload = () => {
            showCropPreview(bgImg, window.location.href);
        };

        bgImg.onerror = () => {
            console.error("Could not load the captured screenshot.");
            window.hasLucidFlowInjected = false;
        };
    });
}

function showCropPreview(screenshot, pageUrl) {
    const overlay = document.createElement('div');
    Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483646',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        boxSizing: 'border-box',
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        fontFamily: 'Arial, sans-serif'
    });
    overlay.tabIndex = -1;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Screenshot crop preview');

    const panel = document.createElement('div');
    Object.assign(panel.style, {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '12px',
        maxWidth: '96vw',
        maxHeight: '96vh',
        padding: '20px',
        boxSizing: 'border-box',
        overflow: 'auto',
        borderRadius: '10px',
        backgroundColor: '#fff',
        color: '#222',
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)'
    });
    overlay.appendChild(panel);

    const heading = document.createElement('h2');
    heading.textContent = 'Crop screenshot';
    Object.assign(heading.style, { margin: '0', fontSize: '20px' });
    panel.appendChild(heading);

    const instruction = document.createElement('p');
    instruction.textContent = 'Drag over the preview to select an area, then choose Crop & Continue. Close or use the full screenshot to skip cropping.';
    Object.assign(instruction.style, {
        maxWidth: '720px',
        margin: '0',
        textAlign: 'center',
        fontSize: '14px',
        lineHeight: '1.4'
    });
    panel.appendChild(instruction);

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.textContent = '\u00d7';
    closeButton.setAttribute('aria-label', 'Skip crop and use the full screenshot');
    closeButton.title = 'Skip crop and use the full screenshot';
    Object.assign(closeButton.style, {
        position: 'absolute',
        top: '8px',
        right: '10px',
        width: '34px',
        height: '34px',
        padding: '0',
        border: '0',
        borderRadius: '50%',
        backgroundColor: '#f1f3f5',
        color: '#333',
        fontSize: '26px',
        lineHeight: '30px',
        cursor: 'pointer'
    });
    panel.appendChild(closeButton);

    const canvas = document.createElement('canvas');
    canvas.width = screenshot.naturalWidth;
    canvas.height = screenshot.naturalHeight;
    const scale = Math.min(
        (window.innerWidth * 0.88) / canvas.width,
        (window.innerHeight * 0.68) / canvas.height,
        1
    );
    canvas.style.width = `${Math.round(canvas.width * scale)}px`;
    canvas.style.height = `${Math.round(canvas.height * scale)}px`;
    canvas.style.maxWidth = '88vw';
    canvas.style.maxHeight = '68vh';
    canvas.style.objectFit = 'contain';
    canvas.style.border = '1px solid #bbb';
    canvas.style.cursor = 'crosshair';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', 'Screenshot preview. Drag to select a crop area.');
    panel.appendChild(canvas);

    const controls = document.createElement('div');
    Object.assign(controls.style, {
        display: 'flex',
        justifyContent: 'center',
        flexWrap: 'wrap',
        gap: '10px'
    });
    panel.appendChild(controls);

    const fullScreenshotButton = document.createElement('button');
    fullScreenshotButton.type = 'button';
    fullScreenshotButton.textContent = 'Use full screenshot';
    Object.assign(fullScreenshotButton.style, {
        padding: '9px 14px',
        border: '1px solid #aaa',
        borderRadius: '5px',
        backgroundColor: '#fff',
        color: '#222',
        cursor: 'pointer'
    });
    controls.appendChild(fullScreenshotButton);

    const cropButton = document.createElement('button');
    cropButton.type = 'button';
    cropButton.textContent = 'Crop & Continue';
    cropButton.disabled = true;
    Object.assign(cropButton.style, {
        padding: '9px 14px',
        border: '0',
        borderRadius: '5px',
        backgroundColor: '#0056b3',
        color: '#fff',
        cursor: 'pointer',
        opacity: '0.55'
    });
    controls.appendChild(cropButton);

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the screenshot crop preview.');
    let isDrawing = false;
    let startPoint;
    let currentPoint;
    let selection;

    const fullImageCanvas = document.createElement('canvas');
    fullImageCanvas.width = screenshot.naturalWidth;
    fullImageCanvas.height = screenshot.naturalHeight;
    const fullImageContext = fullImageCanvas.getContext('2d');
    if (!fullImageContext) throw new Error('Could not prepare the screenshot preview.');
    fullImageContext.drawImage(screenshot, 0, 0);
    const fullScreenshot = fullImageCanvas.toDataURL('image/jpeg', 0.8);

    const drawPreview = () => {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(screenshot, 0, 0);
        if (!selection) return;

        context.fillStyle = 'rgba(0, 0, 0, 0.45)';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(
            screenshot,
            selection.x, selection.y, selection.width, selection.height,
            selection.x, selection.y, selection.width, selection.height
        );
        context.strokeStyle = '#ff2d55';
        context.lineWidth = Math.max(2, canvas.width / Math.max(1, window.innerWidth) * 2);
        context.strokeRect(selection.x, selection.y, selection.width, selection.height);
    };

    const getCanvasPoint = (event) => {
        const bounds = canvas.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(
                canvas.width,
                (event.clientX - bounds.left) * canvas.width / bounds.width
            )),
            y: Math.max(0, Math.min(
                canvas.height,
                (event.clientY - bounds.top) * canvas.height / bounds.height
            ))
        };
    };

    const skipCrop = () => {
        overlay.remove();
        showFormOverlay(fullScreenshot, pageUrl);
    };

    closeButton.addEventListener('click', skipCrop);
    fullScreenshotButton.addEventListener('click', skipCrop);
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') skipCrop();
    });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        isDrawing = true;
        canvas.setPointerCapture(event.pointerId);
        startPoint = getCanvasPoint(event);
        currentPoint = startPoint;
        selection = null;
        cropButton.disabled = true;
        cropButton.style.opacity = '0.55';
        drawPreview();
    });
    canvas.addEventListener('pointermove', (event) => {
        if (!isDrawing) return;
        currentPoint = getCanvasPoint(event);
        const left = Math.min(startPoint.x, currentPoint.x);
        const top = Math.min(startPoint.y, currentPoint.y);
        selection = {
            x: Math.floor(left),
            y: Math.floor(top),
            width: Math.ceil(Math.abs(currentPoint.x - startPoint.x)),
            height: Math.ceil(Math.abs(currentPoint.y - startPoint.y))
        };
        drawPreview();
    });
    canvas.addEventListener('pointerup', (event) => {
        if (!isDrawing || event.button !== 0) return;
        isDrawing = false;
        currentPoint = getCanvasPoint(event);
        const left = Math.min(startPoint.x, currentPoint.x);
        const top = Math.min(startPoint.y, currentPoint.y);
        selection = {
            x: Math.floor(left),
            y: Math.floor(top),
            width: Math.ceil(Math.abs(currentPoint.x - startPoint.x)),
            height: Math.ceil(Math.abs(currentPoint.y - startPoint.y))
        };
        if (selection.width < 2 || selection.height < 2) {
            selection = null;
        }
        cropButton.disabled = !selection;
        cropButton.style.opacity = selection ? '1' : '0.55';
        drawPreview();
    });
    canvas.addEventListener('pointercancel', () => {
        isDrawing = false;
        selection = null;
        cropButton.disabled = true;
        cropButton.style.opacity = '0.55';
        drawPreview();
    });
    cropButton.addEventListener('click', () => {
        if (!selection) return;
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = selection.width;
        cropCanvas.height = selection.height;
        const cropContext = cropCanvas.getContext('2d');
        if (!cropContext) throw new Error('Could not create the selected screenshot crop.');
        cropContext.drawImage(
            screenshot,
            selection.x, selection.y, selection.width, selection.height,
            0, 0, selection.width, selection.height
        );
        const croppedImage = cropCanvas.toDataURL('image/jpeg', 0.8);
        overlay.remove();
        showFormOverlay(croppedImage, pageUrl);
    });

    drawPreview();
    document.body.appendChild(overlay);
    overlay.focus();
}

function showFormOverlay(imageData, pageUrl) {
    const style = document.createElement('style');
    style.textContent = `
        .lf-modal, .lf-modal * { box-sizing: border-box; }
        .lf-modal {
            position: fixed; inset: 0; z-index: 2147483647; display: flex;
            align-items: center; justify-content: center; padding: 18px;
            background: rgba(15, 23, 42, .62); font: 14px/1.45 Arial, sans-serif;
            color: #172033;
        }
        .lf-card {
            position: relative; width: min(560px, 96vw); max-height: 92vh;
            overflow-y: auto; padding: 26px; border: 1px solid #e2e8f0;
            border-radius: 16px; background: #fff;
            box-shadow: 0 24px 70px rgba(15, 23, 42, .3);
        }
        .lf-header { padding-right: 32px; }
        .lf-title { margin: 0; color: #101828; font-size: 22px; }
        .lf-intro { margin: 6px 0 18px; color: #667085; }
        .lf-close {
            position: absolute; top: 16px; right: 16px; width: 34px; height: 34px;
            border: 0; border-radius: 9px; background: #f2f4f7; color: #475467;
            font-size: 22px; cursor: pointer;
        }
        .lf-preview {
            display: block; width: 100%; max-height: 170px; margin-bottom: 18px;
            border: 1px solid #e4e7ec; border-radius: 10px; background: #f8fafc;
            object-fit: contain;
        }
        .lf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .lf-field { min-width: 0; }
        .lf-field-wide { grid-column: 1 / -1; }
        .lf-label { display: block; margin-bottom: 6px; color: #344054; font-weight: 600; }
        .lf-required { color: #d92d20; }
        .lf-control {
            display: block; width: 100%; min-height: 42px; padding: 10px 12px;
            border: 1px solid #d0d5dd; border-radius: 8px; background: #fff;
            color: #101828; font: inherit; outline: none;
            transition: border-color .15s, box-shadow .15s;
        }
        .lf-control:focus { border-color: #6172f3; box-shadow: 0 0 0 3px rgba(97, 114, 243, .16); }
        .lf-control[readonly] { background: #f9fafb; color: #667085; }
        textarea.lf-control { min-height: 100px; resize: vertical; }
        .lf-help { margin: 5px 0 0; color: #667085; font-size: 12px; }
        .lf-save {
            width: 100%; min-height: 44px; margin-top: 18px; border: 0;
            border-radius: 9px; background: #465fff; color: #fff;
            font: inherit; font-weight: 700; cursor: pointer;
        }
        .lf-save:hover:not(:disabled) { background: #3547df; }
        .lf-save:disabled { cursor: not-allowed; opacity: .58; }
        .lf-status { min-height: 20px; margin: 10px 0 0; color: #475467; text-align: center; }
        @media (max-width: 520px) {
            .lf-card { padding: 20px; }
            .lf-grid { grid-template-columns: 1fr; gap: 12px; }
            .lf-field-wide { grid-column: auto; }
        }
    `;
    document.head.appendChild(style);

    const modal = document.createElement('div');
    modal.className = 'lf-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'lf-title');
    modal.innerHTML = `
        <section class="lf-card">
            <button id="lf-closeBtn" class="lf-close" type="button" aria-label="Close" title="Close">&times;</button>
            <header class="lf-header">
                <h2 id="lf-title" class="lf-title">Save a finding</h2>
                <p class="lf-intro">Complete each required field. The screenshot and page URL are attached automatically.</p>
            </header>
            <img id="lf-preview" class="lf-preview" alt="Screenshot attached to this finding">
            <form id="lf-form">
                <div class="lf-grid">
                    <div class="lf-field">
                        <label class="lf-label" for="lf-findingId">Finding ID</label>
                        <input class="lf-control" type="text" id="lf-findingId" readonly aria-describedby="lf-status">
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-journeyId">Journey ID <span class="lf-required" aria-hidden="true">*</span></label>
                        <input class="lf-control" type="text" id="lf-journeyId" value="J01" required maxlength="100" autocomplete="off">
                    </div>
                    <div class="lf-field lf-field-wide">
                        <label class="lf-label" for="lf-url">Page URL</label>
                        <input class="lf-control" type="url" id="lf-url" readonly>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-pageStep">Page / Step <span class="lf-required" aria-hidden="true">*</span></label>
                        <input class="lf-control" type="number" id="lf-pageStep" min="1" step="1" value="1" required>
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-scope">Scope <span class="lf-required" aria-hidden="true">*</span></label>
                        <select class="lf-control" id="lf-scope" required>
                            <option value="">Choose a scope</option>
                            <option value="Single Page / Flow">Single Page / Flow</option>
                            <option value="Site-Wide / Template">Site-Wide / Template</option>
                        </select>
                    </div>
                    <div class="lf-field lf-field-wide">
                        <label class="lf-label" for="lf-patternCategory">Pattern Category <span class="lf-required" aria-hidden="true">*</span></label>
                        <input class="lf-control" type="text" id="lf-patternCategory" required maxlength="200" placeholder="e.g. Forced continuity">
                    </div>
                    <div class="lf-field">
                        <label class="lf-label" for="lf-screenshotFilename">Screenshot filename</label>
                        <input class="lf-control" type="text" id="lf-screenshotFilename" readonly>
                    </div>
                    <div class="lf-field lf-field-wide">
                        <label class="lf-label" for="lf-rawObservation">Raw factual observation <span class="lf-required" aria-hidden="true">*</span></label>
                        <textarea class="lf-control" id="lf-rawObservation" rows="4" required maxlength="5000" placeholder="Describe only what is visible or what happens on the page."></textarea>
                        <p class="lf-help">Keep it factual and specific; avoid assumptions about intent.</p>
                    </div>
                </div>
                <button id="lf-saveBtn" class="lf-save" type="submit" disabled>Save to Odoo</button>
                <p id="lf-status" class="lf-status" role="status" aria-live="polite"></p>
            </form>
        </section>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#lf-preview').src = imageData;

    const findingIdEl = modal.querySelector('#lf-findingId');
    const journeyIdEl = modal.querySelector('#lf-journeyId');
    const urlEl = modal.querySelector('#lf-url');
    const pageStepEl = modal.querySelector('#lf-pageStep');
    const scopeEl = modal.querySelector('#lf-scope');
    const patternCategoryEl = modal.querySelector('#lf-patternCategory');
    const screenshotFilenameEl = modal.querySelector('#lf-screenshotFilename');
    const rawObservationEl = modal.querySelector('#lf-rawObservation');
    const saveButton = modal.querySelector('#lf-saveBtn');
    const statusEl = modal.querySelector('#lf-status');
    const form = modal.querySelector('#lf-form');
    let findingIdReady = false;
    urlEl.value = pageUrl;
    statusEl.textContent = 'Checking the next available Finding ID...';

    const closeModal = () => {
        modal.remove();
        style.remove();
        window.hasLucidFlowInjected = false;
    };
    modal.querySelector('#lf-closeBtn').addEventListener('click', closeModal);
    modal.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeModal();
    });

    fetch('https://extension-j3zx.onrender.com/next-finding-id', { cache: 'no-store' })
        .then(async (response) => {
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Could not get the next Finding ID.');
            if (typeof data.findingId !== 'string' || !/^F-\d+$/.test(data.findingId)) {
                throw new Error('Backend returned an invalid Finding ID.');
            }
            findingIdEl.value = data.findingId;
            screenshotFilenameEl.value = `${data.findingId}.jpg`;
            findingIdReady = true;
            saveButton.disabled = false;
            statusEl.textContent = 'Ready to save.';
            statusEl.style.color = '#555';
        })
        .catch((error) => {
            statusEl.textContent = `Could not load a unique Finding ID: ${error.message}`;
            statusEl.style.color = 'red';
        });

    setTimeout(() => journeyIdEl.focus(), 100);

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const journeyId = journeyIdEl.value.trim();
        const pageStep = Number(pageStepEl.value);
        const scope = scopeEl.value;
        const patternCategory = patternCategoryEl.value.trim();
        const rawObservation = rawObservationEl.value.trim();

        if (!findingIdReady) {
            statusEl.textContent = 'A unique Finding ID has not been loaded yet.';
            statusEl.style.color = "red";
            return;
        }
        if (!journeyId || !scope || !patternCategory || !rawObservation || !Number.isInteger(pageStep) || pageStep < 1) {
            statusEl.textContent = 'Complete all required fields before saving.';
            statusEl.style.color = 'red';
            return;
        }

        statusEl.textContent = "Saving to Odoo...";
        statusEl.style.color = "blue";
        saveButton.disabled = true;

        try {
            const response = await fetch('https://extension-j3zx.onrender.com/save-finding', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    journeyId,
                    pageStep,
                    scope,
                    patternCategory,
                    rawObservation,
                    url: pageUrl,
                    imageBase64: imageData
                })
            });

            const data = await response.json();
            if (!response.ok || !data.success) throw new Error(data.error || 'Could not save this finding.');
            findingIdEl.value = data.findingId;
            screenshotFilenameEl.value = data.screenshotFilename;
            statusEl.textContent = `✅ Saved ${data.findingId} to Knowledge and spreadsheet row ${data.row}.`;
            statusEl.style.color = 'green';
            setTimeout(closeModal, 4000);
        } catch (err) {
            statusEl.textContent = `❌ ${err.message || 'Could not save this finding.'}`;
            statusEl.style.color = 'red';
            saveButton.disabled = false;
        }
    });
}