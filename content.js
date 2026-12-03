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
    const modal = document.createElement('div');
    modal.style.position = 'fixed';
    modal.style.top = '50%';
    modal.style.left = '50%';
    modal.style.transform = 'translate(-50%, -50%)';
    modal.style.backgroundColor = 'white';
    modal.style.padding = '20px';
    modal.style.borderRadius = '8px';
    modal.style.boxShadow = '0 4px 12px rgba(0,0,0,0.3)';
    modal.style.zIndex = '2147483647';
    modal.style.fontFamily = 'Arial, sans-serif';
    modal.style.width = '440px';
    modal.style.maxWidth = '90vw';
    modal.style.maxHeight = '85vh';
    modal.style.overflowY = 'auto';
    modal.style.color = '#333';

    modal.innerHTML = `
        <button id="lf-closeBtn" type="button" aria-label="Close" title="Close" style="position:absolute; top:6px; right:8px; width:28px; height:28px; padding:0; border:0; background:transparent; color:#555; font-size:24px; line-height:24px; cursor:pointer;">&times;</button>
        <h3 style="margin-top:0; border-bottom: 1px solid #ddd; padding-bottom: 10px;">Save Finding</h3>
        <img src="${imageData}" alt="Screenshot preview" style="display:block; max-width:100%; max-height:180px; margin:0 auto 12px; object-fit:contain;">
        <label for="lf-findingId" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Finding ID:</label>
        <input type="text" id="lf-findingId" readonly style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box; background:#f3f4f6;">

        <label for="lf-journeyId" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Journey ID:</label>
        <input type="text" id="lf-journeyId" value="J01" style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box;">

        <label for="lf-url" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Clean Canonical URL:</label>
        <input type="text" id="lf-url" readonly style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box; background:#f3f4f6;">

        <label for="lf-pageStep" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Page / Step:</label>
        <input type="number" id="lf-pageStep" min="1" step="1" value="1" style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box;">

        <label for="lf-scope" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Scope:</label>
        <select id="lf-scope" style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box;">
            <option value="">Select scope</option>
            <option value="Single Page / Flow">Single Page / Flow</option>
            <option value="Site-Wide / Template">Site-Wide / Template</option>
        </select>

        <label for="lf-patternCategory" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Pattern Category:</label>
        <input type="text" id="lf-patternCategory" style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box;" placeholder="Enter pattern category">

        <label for="lf-screenshotFilename" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Screenshot Filename:</label>
        <input type="text" id="lf-screenshotFilename" readonly style="width:100%; margin-bottom:10px; padding:8px; box-sizing:border-box; background:#f3f4f6;">

        <label for="lf-rawObservation" style="display:block; margin-bottom:5px; font-weight:bold; font-size:14px;">Raw Factual Observation:</label>
        <textarea id="lf-rawObservation" rows="4" style="width:100%; margin-bottom:15px; padding:8px; box-sizing:border-box; resize:vertical;"></textarea>

        <button id="lf-saveBtn" disabled style="width:100%; padding:10px; background:#0056b3; color:white; border:none; border-radius:4px; cursor:pointer; font-weight:bold;">Save to Odoo</button>
        <div id="lf-status" role="status" aria-live="polite" style="margin-top:10px; text-align:center; color:#555; font-weight:bold;"></div>
    `;

    document.body.appendChild(modal);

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
    let findingIdReady = false;
    urlEl.value = pageUrl;
    statusEl.textContent = 'Checking the next available Finding ID...';

    const closeModal = () => {
        modal.remove();
        window.hasLucidFlowInjected = false;
    };
    modal.querySelector('#lf-closeBtn').addEventListener('click', closeModal);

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

    saveButton.addEventListener('click', async () => {
        const journeyId = journeyIdEl.value.trim();
        const pageStep = Number(pageStepEl.value);
        const scope = scopeEl.value;

        if (!findingIdReady) {
            statusEl.textContent = 'A unique Finding ID has not been loaded yet.';
            statusEl.style.color = "red";
            return;
        }
        if (!journeyId || !scope || !Number.isInteger(pageStep) || pageStep < 1) {
            statusEl.textContent = 'Enter a Journey ID, a valid Page / Step, and select a Scope.';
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
                    patternCategory: patternCategoryEl.value.trim(),
                    rawObservation: rawObservationEl.value.trim(),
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