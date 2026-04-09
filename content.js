(() => {
  // When the extension reloads, old content scripts keep running with stale state.
  // Disable any previous instance before setting up the new one.
  if (window.__h2aCleanup) window.__h2aCleanup();

  // Strip hash fragment so URL keys are consistent
  const pageUrl = location.origin + location.pathname + location.search;
  let isEnabled = false;

  window.__h2aCleanup = () => {
    isEnabled = false;
    removeSavePopup();
  };

  // ── Helpers ──

  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function msg(data) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(data, (response) => {
          if (chrome.runtime.lastError) {
            resolve(data.type === "getHighlights" ? [] : null);
            return;
          }
          resolve(response);
        });
      } catch {
        resolve(data.type === "getHighlights" ? [] : null);
      }
    });
  }

  // ── Save popup (appears near selection) ──

  function showSavePopup(selectedText, range) {
    removeSavePopup();

    // Immediately apply a temporary highlight so the selection stays visible
    const tempMarks = wrapRangeTextNodes(range, "page-highlighter-mark page-highlighter-temp");

    // Shadow DOM host for style isolation
    const host = document.createElement("div");
    host.id = "ph-save-popup";
    host.style.cssText = `
      position: absolute; z-index: 2147483646; width: 260px;
    `;

    // Use getClientRects to find the last line of the highlight
    // Collect rects from all wrapped marks
    const allRects = [];
    for (const m of tempMarks) {
      const r = m.getClientRects();
      for (let i = 0; i < r.length; i++) allRects.push(r[i]);
    }
    if (allRects.length === 0) {
      const r = range.getClientRects();
      for (let i = 0; i < r.length; i++) allRects.push(r[i]);
    }
    const lastLineRect = allRects.length > 0 ? allRects[allRects.length - 1] : range.getBoundingClientRect();
    host.style.top = window.scrollY + lastLineRect.bottom + 8 + "px";
    const popupLeft = window.scrollX + lastLineRect.right;
    host.style.left = Math.min(popupLeft, window.innerWidth + window.scrollX - 270) + "px";

    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .popup {
          background: #fff; border: 1px solid #ddd; border-radius: 8px;
          box-shadow: 0 4px 16px rgba(0,0,0,0.15); padding: 12px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 13px; color: #333; width: 260px;
        }
        textarea {
          width: 100%; padding: 6px 8px; border: 1px solid #ddd;
          border-radius: 4px; font-size: 13px; resize: none; outline: none;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          overflow: hidden; min-height: 28px; color: #333; background: #fff;
          margin-bottom: 8px;
        }
        textarea:focus { border-color: #4f6f52; }
        textarea::placeholder { color: #999; }
        .actions { display: flex; gap: 6px; justify-content: flex-end; }
        button {
          padding: 5px 12px; border-radius: 4px; cursor: pointer;
          font-size: 13px; font-family: inherit; line-height: 1.4;
        }
        .cancel-btn { border: 1px solid #ddd; background: #fff; color: #333; }
        .cancel-btn:hover { background: #f5f5f5; }
        .save-btn { border: none; background: #4f6f52; color: #fff; font-weight: 600; }
        .save-btn:hover { background: #3d5940; }
      </style>
      <div class="popup">
        <textarea id="ph-comment" placeholder="Add a note (optional)" rows="1"></textarea>
        <div class="actions">
          <button class="cancel-btn" id="ph-cancel">Cancel</button>
          <button class="save-btn" id="ph-save">Save</button>
        </div>
      </div>
    `;

    const popup = shadow;

    // Auto-expand textarea as user types
    const commentEl = shadow.getElementById("ph-comment");
    commentEl.addEventListener("input", () => {
      commentEl.style.height = "auto";
      commentEl.style.height = commentEl.scrollHeight + "px";
    });

    // Prevent mouse events inside popup from triggering selection handler
    host.addEventListener("mouseup", (e) => e.stopPropagation());
    host.addEventListener("mousedown", (e) => e.stopPropagation());

    shadow.getElementById("ph-cancel").addEventListener("click", () => {
      tempMarks.forEach((m) => removeTempMark(m));
      removeSavePopup();
    });

    shadow.getElementById("ph-save").addEventListener("click", async () => {
      const comment = commentEl.value.trim();
      const highlight = {
        id: generateId(),
        text: selectedText,
        comment,
        timestamp: new Date().toISOString(),
      };

      const highlights = await msg({
        type: "saveHighlight",
        url: pageUrl,
        highlight,
      });

      // Convert temp marks to permanent
      tempMarks.forEach((m) => {
        m.classList.remove("page-highlighter-temp");
        m.dataset.highlightId = highlight.id;
      });

      removeSavePopup();

      // Always open side panel on save
      msg({ type: "openSidePanel" });
    });

    // Enter key saves
    commentEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        shadow.getElementById("ph-save").click();
      }
    });
  }

  function removeTempMark(mark) {
    if (mark && mark.parentNode) {
      mark.replaceWith(...mark.childNodes);
    }
  }

  function removeSavePopup() {
    const el = document.getElementById("ph-save-popup");
    if (el) el.remove();
    // Also remove any lingering temp marks (e.g. if canceled)
    document.querySelectorAll("mark.page-highlighter-temp").forEach((m) => {
      m.replaceWith(...m.childNodes);
    });
  }

  // ── Visual highlighting ──

  // Wraps each text node within a range in a <mark> element.
  // Works across element boundaries (bold, italic, links, etc.)
  function wrapRangeTextNodes(range, className, id) {
    const marks = [];

    // Collect text nodes within the range
    const walker = document.createTreeWalker(
      range.commonAncestorContainer.nodeType === Node.TEXT_NODE
        ? range.commonAncestorContainer.parentNode
        : range.commonAncestorContainer,
      NodeFilter.SHOW_TEXT,
      null
    );

    const textNodes = [];
    while (walker.nextNode()) {
      if (range.intersectsNode(walker.currentNode)) {
        textNodes.push(walker.currentNode);
      }
    }

    for (const node of textNodes) {
      const nodeRange = document.createRange();

      // Clamp start/end to the selection range
      if (node === range.startContainer) {
        nodeRange.setStart(node, range.startOffset);
      } else {
        nodeRange.setStart(node, 0);
      }
      if (node === range.endContainer) {
        nodeRange.setEnd(node, range.endOffset);
      } else {
        nodeRange.setEnd(node, node.textContent.length);
      }

      // Skip empty ranges
      if (nodeRange.toString().length === 0) continue;

      try {
        const mark = document.createElement("mark");
        mark.className = className;
        if (id) mark.dataset.highlightId = id;
        nodeRange.surroundContents(mark);
        marks.push(mark);
      } catch {
        // Skip nodes that can't be wrapped
      }
    }

    return marks;
  }

  function applyHighlightMark(range, id) {
    return wrapRangeTextNodes(range, "page-highlighter-mark", id);
  }

  // Search for text that spans multiple DOM nodes (e.g. "bold text normal text")
  function findTextAcrossNodes(searchText) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    // Build a concatenated text with node boundaries tracked
    for (let i = 0; i < nodes.length; i++) {
      let concat = "";
      let segments = []; // { node, startInConcat, length }
      for (let j = i; j < nodes.length && concat.length < searchText.length + 200; j++) {
        const text = nodes[j].textContent;
        segments.push({ node: nodes[j], startInConcat: concat.length, length: text.length });
        concat += text;

        const idx = concat.indexOf(searchText);
        if (idx === -1) continue;

        // Found it — build a range
        const range = document.createRange();
        const endIdx = idx + searchText.length;

        for (const seg of segments) {
          const segEnd = seg.startInConcat + seg.length;
          if (idx >= seg.startInConcat && idx < segEnd) {
            range.setStart(seg.node, idx - seg.startInConcat);
          }
          if (endIdx > seg.startInConcat && endIdx <= segEnd) {
            range.setEnd(seg.node, endIdx - seg.startInConcat);
            return range;
          }
        }
        break;
      }
    }
    return null;
  }

  function tryReHighlight(highlights) {
    if (!highlights.length) return;

    for (const h of highlights) {
      if (document.querySelector(`mark[data-highlight-id="${h.id}"]`)) continue;

      // Try single text node first (fast path)
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      let found = false;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const idx = node.textContent.indexOf(h.text);
        if (idx === -1) continue;
        try {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + h.text.length);
          applyHighlightMark(range, h.id);
          found = true;
        } catch {}
        break;
      }

      // If not found in a single node, search across nodes
      if (!found) {
        const range = findTextAcrossNodes(h.text);
        if (range) {
          applyHighlightMark(range, h.id);
        }
      }
    }
  }

  // ── Listen for selection ──

  document.addEventListener("mouseup", (e) => {
    if (!isEnabled) return;
    const inPopup = e.target.closest("#ph-save-popup");
    if (inPopup) return;

    const selection = window.getSelection();
    const text = selection?.toString().trim();

    if (text && text.length > 0) {
      const range = selection.getRangeAt(0);
      showSavePopup(text, range.cloneRange());
    } else {
      removeSavePopup();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") removeSavePopup();
  });

  // Click on a highlight mark opens the side panel
  document.addEventListener("click", (e) => {
    const mark = e.target.closest("mark.page-highlighter-mark");
    if (mark && !mark.classList.contains("page-highlighter-temp")) {
      e.preventDefault();
      e.stopPropagation();
      msg({ type: "openSidePanel" });
    }
  });

  // Listen for messages from popup and side panel
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "setEnabled") {
      isEnabled = message.enabled;
      // Remove any open popup when disabling
      if (!isEnabled) removeSavePopup();
      return;
    }
    if (message.type === "removeHighlightMark") {
      const mark = document.querySelector(
        `mark[data-highlight-id="${message.id}"]`
      );
      if (mark) mark.replaceWith(...mark.childNodes);
    }
    if (message.type === "clearHighlightMarks") {
      document.querySelectorAll("mark.page-highlighter-mark").forEach((m) => {
        m.replaceWith(...m.childNodes);
      });
    }
    if (message.type === "scrollToHighlight") {
      const mark = document.querySelector(
        `mark[data-highlight-id="${message.id}"]`
      );
      if (mark) {
        mark.scrollIntoView({ behavior: "smooth", block: "center" });
        // Flash effect
        mark.style.outline = "2px solid #4f6f52";
        mark.style.outlineOffset = "2px";
        setTimeout(() => {
          mark.style.outline = "";
          mark.style.outlineOffset = "";
        }, 1500);
      }
    }
  });

  // ── Init ──

  async function init() {
    try {
      // Check if this tab is disabled
      const enabled = await msg({ type: "checkEnabled" });
      isEnabled = (enabled === true);

      const highlights = await msg({ type: "getHighlights", url: pageUrl });
      if (highlights && highlights.length > 0) {
        tryReHighlight(highlights);
      }
    } catch {
      // Non-fatal
    }
  }

  init();
})();
