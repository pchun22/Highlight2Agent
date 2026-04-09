// Use session storage keyed by tab ID — persists across soft refresh, clears on tab close
// Session storage also clears when the browser closes entirely.

// Ensure session storage persists when service worker goes idle
chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });

// Keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  if (command === "toggle-highlighting") {
    const result = await chrome.storage.session.get("enabledTabs");
    let enabledTabs = result.enabledTabs || [];
    const isEnabled = enabledTabs.includes(tab.id);

    if (isEnabled) {
      enabledTabs = enabledTabs.filter((id) => id !== tab.id);
    } else {
      enabledTabs.push(tab.id);
    }

    await chrome.storage.session.set({ enabledTabs });
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "setEnabled", enabled: !isEnabled });
    } catch {}
  }

  if (command === "toggle-sidebar") {
    chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  }
});

// Helper: storage key for a tab's highlights
function tabKey(tabId) {
  return "tab_" + tabId;
}

// Clean up when tab is closed
chrome.tabs.onRemoved.addListener(async (tabId) => {
  chrome.storage.session.remove(tabKey(tabId));
  // Remove from enabledTabs
  const result = await chrome.storage.session.get("enabledTabs");
  let enabledTabs = result.enabledTabs || [];
  enabledTabs = enabledTabs.filter((id) => id !== tabId);
  chrome.storage.session.set({ enabledTabs });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // For messages from content scripts, use the sender's tab ID
  // For messages from the side panel, the tabId is passed in the message
  const tabId = sender.tab?.id || message.tabId;

  if (message.type === "getHighlights") {
    const key = tabKey(tabId);
    chrome.storage.session.get(key, (result) => {
      sendResponse(result[key] || []);
    });
    return true;
  }

  if (message.type === "saveHighlight") {
    const key = tabKey(tabId);
    chrome.storage.session.get(key, (result) => {
      const highlights = result[key] || [];
      highlights.push(message.highlight);
      chrome.storage.session.set({ [key]: highlights }, () => {
        sendResponse(highlights);
      });
    });
    return true;
  }

  if (message.type === "deleteHighlight") {
    const key = tabKey(tabId);
    chrome.storage.session.get(key, (result) => {
      const highlights = (result[key] || []).filter((h) => h.id !== message.id);
      chrome.storage.session.set({ [key]: highlights }, () => {
        sendResponse(highlights);
      });
    });
    return true;
  }

  if (message.type === "updateHighlightComment") {
    const key = tabKey(tabId);
    chrome.storage.session.get(key, (result) => {
      const highlights = result[key] || [];
      const h = highlights.find((h) => h.id === message.id);
      if (h) {
        h.comment = message.comment;
        chrome.storage.session.set({ [key]: highlights }, () => {
          sendResponse(true);
        });
      } else {
        sendResponse(false);
      }
    });
    return true;
  }

  if (message.type === "clearHighlights") {
    const key = tabKey(tabId);
    chrome.storage.session.remove(key, () => {
      sendResponse([]);
    });
    return true;
  }

  if (message.type === "getEndpoints") {
    chrome.storage.sync.get("endpoints", (result) => {
      sendResponse(result.endpoints || []);
    });
    return true;
  }

  if (message.type === "saveEndpoints") {
    chrome.storage.sync.set({ endpoints: message.endpoints }, () => {
      sendResponse(true);
    });
    return true;
  }

  if (message.type === "openSidePanel") {
    const tid = sender.tab?.id;
    if (tid) {
      chrome.sidePanel.open({ tabId: tid }).catch(() => {});
    }
    sendResponse(true);
    return true;
  }

  if (message.type === "checkEnabled") {
    const tid = sender.tab?.id;
    if (tid) {
      chrome.storage.session.get("enabledTabs", (result) => {
        const enabledTabs = result.enabledTabs || [];
        sendResponse(enabledTabs.includes(tid));
      });
    } else {
      sendResponse(false);
    }
    return true;
  }
});
