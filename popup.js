const toggle = document.getElementById("toggle");
const statusText = document.getElementById("status-text");
const sidebarBtn = document.getElementById("open-sidebar");

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function updateUI(enabled) {
  toggle.checked = enabled;
  statusText.textContent = enabled ? "Active on this tab" : "Disabled on this tab";
  sidebarBtn.disabled = !enabled;
}

// Load current state for this tab
(async () => {
  const tab = await getCurrentTab();
  if (!tab) return;

  const result = await chrome.storage.session.get("enabledTabs");
  const enabledTabs = result.enabledTabs || [];
  updateUI(enabledTabs.includes(tab.id));
})();

// Toggle on/off
toggle.addEventListener("change", async () => {
  const tab = await getCurrentTab();
  if (!tab) return;

  const enabled = toggle.checked;
  const result = await chrome.storage.session.get("enabledTabs");
  let enabledTabs = result.enabledTabs || [];

  if (enabled) {
    if (!enabledTabs.includes(tab.id)) {
      enabledTabs.push(tab.id);
    }
  } else {
    enabledTabs = enabledTabs.filter((id) => id !== tab.id);
  }

  await chrome.storage.session.set({ enabledTabs });

  // Tell content script to enable/disable
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "setEnabled",
      enabled,
    });
  } catch {}

  updateUI(enabled);
});

// React to external changes (e.g. keyboard shortcut toggled while popup is open)
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === "session" && changes.enabledTabs) {
    const tab = await getCurrentTab();
    if (!tab) return;
    const enabledTabs = changes.enabledTabs.newValue || [];
    updateUI(enabledTabs.includes(tab.id));
  }
});

// Open sidebar
sidebarBtn.addEventListener("click", async () => {
  const tab = await getCurrentTab();
  if (tab) {
    chrome.sidePanel.open({ tabId: tab.id });
  }
  window.close();
});
