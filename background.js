// 1. When the user clicks the extension icon, inject the content script
chrome.action.onClicked.addListener((tab) => {
    // Check if it's a valid web page (not chrome:// or the web store)
    if (!tab.url.startsWith("http://") && !tab.url.startsWith("https://")) {
        console.log("Cannot capture this page.");
        return;
    }
    
    chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
    });
});

// 2. Listen for the request from content.js to capture the screen
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "captureTab") {
        chrome.tabs.captureVisibleTab(null, { format: "png" }, (dataUrl) => {
            sendResponse({ image: dataUrl });
        });
        return true; // Indicates async response
    }
});