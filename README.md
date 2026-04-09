# Highlight2Agent

A Chrome extension that lets you highlight text on any webpage, add notes, and send your highlights to an AI agent (or any HTTP endpoint) as a JSON payload.

## Features

- **Highlight text** on any page with a toggle (popup or `Cmd+Shift+H`)
- **Add notes** to each highlight inline
- **Side panel** shows all highlights for the current tab with click-to-scroll
- **Send highlights** as a JSON POST to configurable HTTP endpoints
- **Dark mode** support (follows system preference)
- Session-scoped storage — highlights persist across page refreshes but clear when the tab closes

## Install

1. Clone this repo
2. Go to `chrome://extensions` and enable **Developer mode**
3. Click **Load unpacked** and select this folder

## Usage

1. Click the extension icon and toggle **Highlighting** on
2. Select text on the page — a popup appears to save the highlight with an optional note
3. Open the sidebar (`Cmd+Shift+S`) to view, edit, or delete highlights
4. Configure an endpoint under **Manage** in the sidebar footer (e.g. `https://your-agent.com/webhook`)
5. Click **Send Highlights** to POST all highlights as JSON

## Payload format

```json
{
  "pageUrl": "https://example.com/article",
  "pageTitle": "Example Article",
  "highlights": [
    {
      "text": "highlighted text",
      "comment": "your note",
      "timestamp": "2025-04-07T12:00:00.000Z"
    }
  ],
  "instructions": "optional instructions from the text field"
}
```
