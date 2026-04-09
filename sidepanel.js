let currentTabUrl = "";
let currentTabId = null;
let highlights = [];
let endpoints = [];

// ── Helpers ──

function tabMsg(data) {
  if (!currentTabId) return;
  try {
    chrome.tabs.sendMessage(currentTabId, data).catch(() => {});
  } catch {}
}

function msg(data) {
  // Inject tabId so background knows which tab's data to access
  const payload = currentTabId ? { ...data, tabId: currentTabId } : data;
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload).then(resolve).catch(() => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

function escHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

// ── Get current tab info ──

async function getCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      // Strip hash fragment to match content script's key
      try {
        const u = new URL(tab.url);
        currentTabUrl = u.origin + u.pathname + u.search;
      } catch {
        currentTabUrl = tab.url || "";
      }
      currentTabId = tab.id;
    }
  } catch {
    // May fail outside extension context
  }
}

// ── Render highlights ──

function renderHighlights() {
  const list = document.getElementById("highlight-list");
  const title = document.getElementById("title");
  const sendBtn = document.getElementById("send-btn");

  title.textContent = `Highlights (${highlights.length})`;
  sendBtn.disabled = highlights.length === 0;
  resetSendButton();

  if (highlights.length === 0) {
    list.innerHTML =
      '<div class="empty">No highlights on this page yet.<br>Select text on the page to start.</div>';
    return;
  }

  list.innerHTML = highlights
    .map(
      (h) => `
    <div class="card" data-id="${h.id}">
      <div class="card-header">
        <div class="card-text" data-id="${h.id}" title="Click to scroll to highlight">${escHtml(h.text)}</div>
        <button class="delete-btn" data-id="${h.id}">&times;</button>
      </div>
      <div class="card-comment-row" data-id="${h.id}">
        <textarea class="card-comment-input" data-id="${h.id}" rows="1" placeholder="Add a note...">${escHtml(h.comment || "")}</textarea>
      </div>
      <div class="card-time">${new Date(h.timestamp).toLocaleString()}</div>
    </div>
  `
    )
    .join("");

  // Click highlight text to scroll to it on page
  list.querySelectorAll(".card-text").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.dataset.id;
      if (currentTabId) {
        tabMsg({ type: "scrollToHighlight", id });
      }
    });
  });

  // Editable comments — auto-resize and save on blur/enter
  list.querySelectorAll(".card-comment-input").forEach((textarea) => {
    // Auto-resize
    const autoResize = () => {
      textarea.style.height = "auto";
      textarea.style.height = textarea.scrollHeight + "px";
    };
    autoResize(); // initial size
    textarea.addEventListener("input", autoResize);

    // Save on blur
    textarea.addEventListener("blur", () => saveComment(textarea));

    // Save on Enter (shift+enter for newline)
    textarea.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        textarea.blur();
      }
    });
  });

  // Delete buttons
  list.querySelectorAll(".delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = e.target.dataset.id;
      highlights = await msg({ type: "deleteHighlight", url: currentTabUrl, id });
      highlights = highlights || [];
      renderHighlights();
      if (currentTabId) {
        tabMsg({ type: "removeHighlightMark", id });
      }
    });
  });
}

async function saveComment(textarea) {
  const id = textarea.dataset.id;
  const comment = textarea.value.trim();
  const h = highlights.find((h) => h.id === id);
  if (!h || h.comment === comment) return;
  h.comment = comment;
  await msg({ type: "updateHighlightComment", url: currentTabUrl, id, comment });
  resetSendButton();
}

// ── Render endpoints dropdown ──

function renderEndpoints() {
  const select = document.getElementById("endpoint-select");
  const selectedValue = select.value;

  if (endpoints.length === 0) {
    select.innerHTML = '<option value="">No endpoints configured</option>';
    return;
  }

  select.innerHTML = endpoints
    .map(
      (ep) =>
        `<option value="${escHtml(ep.url)}">${escHtml(ep.name || ep.url)}</option>`
    )
    .join("");

  // Restore selection if possible
  if (selectedValue) {
    const option = select.querySelector(`option[value="${CSS.escape(selectedValue)}"]`);
    if (option) option.selected = true;
  }
}

// ── Manage endpoints modal ──

function showManageModal() {
  const existing = document.querySelector(".modal-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const localEndpoints = endpoints.map((ep) => ({ ...ep }));

  function renderModalList() {
    const container = overlay.querySelector("#ep-list");
    container.innerHTML = localEndpoints
      .map(
        (ep, i) => `
      <div class="ep-item" data-idx="${i}">
        <input class="ep-name" type="text" placeholder="Name" value="${escHtml(ep.name)}" data-field="name" data-idx="${i}"/>
        <input class="ep-url" type="text" placeholder="https://..." value="${escHtml(ep.url)}" data-field="url" data-idx="${i}"/>
        <button class="ep-delete" data-idx="${i}">&times;</button>
      </div>
    `
      )
      .join("");

    container.querySelectorAll("input").forEach((input) => {
      input.addEventListener("input", (e) => {
        const idx = parseInt(e.target.dataset.idx);
        const field = e.target.dataset.field;
        localEndpoints[idx][field] = e.target.value;
      });
    });

    container.querySelectorAll(".ep-delete").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const idx = parseInt(e.target.dataset.idx);
        localEndpoints.splice(idx, 1);
        renderModalList();
      });
    });
  }

  overlay.innerHTML = `
    <div class="modal">
      <h3>Manage Endpoints</h3>
      <div id="ep-list"></div>
      <button class="btn-add" id="ep-add">+ Add endpoint</button>
      <div class="modal-actions">
        <button class="btn-secondary" id="ep-cancel">Cancel</button>
        <button class="btn-primary" id="ep-save">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  renderModalList();

  overlay.querySelector("#ep-add").addEventListener("click", () => {
    localEndpoints.push({ name: "", url: "" });
    renderModalList();
    // Focus the new name input
    const inputs = overlay.querySelectorAll(".ep-name");
    inputs[inputs.length - 1]?.focus();
  });

  overlay.querySelector("#ep-cancel").addEventListener("click", () => {
    overlay.remove();
  });

  overlay.querySelector("#ep-save").addEventListener("click", async () => {
    endpoints = localEndpoints.filter((ep) => ep.url.trim());
    await msg({ type: "saveEndpoints", endpoints });
    renderEndpoints();
    overlay.remove();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// ── Send highlights ──

async function sendHighlights() {
  const select = document.getElementById("endpoint-select");
  const url = select.value;
  const instructions = document.getElementById("instructions").value.trim();
  const statusEl = document.getElementById("status");

  if (!url) {
    showStatus("Select an endpoint first", "err");
    return;
  }

  const payload = {
    pageUrl: currentTabUrl,
    pageTitle: "",
    highlights: highlights.map((h) => ({
      text: h.text,
      comment: h.comment,
      timestamp: h.timestamp,
    })),
  };

  if (instructions) {
    payload.instructions = instructions;
  }

  // Get page title from tab
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) payload.pageTitle = tab.title;
  } catch {}

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      setSendButtonSent();
    } else {
      showStatus(`Error: ${resp.status} ${resp.statusText}`, "err");
    }
  } catch (e) {
    showStatus(`Failed: ${e.message}`, "err");
  }
}

function setSendButtonSent() {
  const btn = document.getElementById("send-btn");
  btn.textContent = "Sent";
  btn.disabled = true;
  btn.style.opacity = "0.7";
}

function resetSendButton() {
  const btn = document.getElementById("send-btn");
  if (btn.textContent === "Sent") {
    btn.textContent = "Send Highlights";
    btn.disabled = highlights.length === 0;
    btn.style.opacity = "";
  }
}

function showStatus(text, type) {
  const el = document.getElementById("status");
  el.textContent = text;
  el.className = "status " + type;
  setTimeout(() => {
    if (el.textContent === text) el.textContent = "";
  }, 4000);
}

// ── Clear all ──

async function clearAll() {
  if (highlights.length === 0) return;
  highlights = [];
  await msg({ type: "clearHighlights", url: currentTabUrl });
  renderHighlights();
  if (currentTabId) {
    tabMsg({ type: "clearHighlightMarks" });
  }
}

// ── Listen for storage changes (when content script saves a highlight) ──

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && currentTabId) {
    const key = "tab_" + currentTabId;
    if (changes[key]) {
      highlights = changes[key].newValue || [];
      renderHighlights();
    }
  }
});

// Also re-fetch on tab switch
chrome.tabs.onActivated.addListener(async () => {
  await loadForCurrentTab();
});
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "complete" && tabId === currentTabId) {
    await loadForCurrentTab();
  }
});

async function loadForCurrentTab() {
  await getCurrentTab();
  highlights = (await msg({ type: "getHighlights", url: currentTabUrl })) || [];
  endpoints = (await msg({ type: "getEndpoints" })) || [];
  renderHighlights();
  renderEndpoints();
}

// ── Event listeners ──

document.getElementById("clear-all").addEventListener("click", clearAll);
document.getElementById("manage-endpoints").addEventListener("click", showManageModal);
document.getElementById("send-btn").addEventListener("click", sendHighlights);
document.getElementById("instructions").addEventListener("input", resetSendButton);
document.getElementById("endpoint-select").addEventListener("change", resetSendButton);

// ── Init ──

loadForCurrentTab();
