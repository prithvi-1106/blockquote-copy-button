# Blockquote Copy Button

Add a subtle hover copy button to regular Markdown blockquotes in Obsidian Reading View and Live Preview.

| Hover to copy | Copied confirmation |
| --- | --- |
| ![Hover to copy blockquote](./assets/demo-hover.png) | ![Copied confirmation checkmark](./assets/demo-copied.png) |

## What it does

- Adds a small copy icon button to the top-right corner of every regular Markdown blockquote in both **Reading View** and **Live Preview**.
- Leaves **Source Mode** untouched.
- Skips Obsidian callouts (`> [!...]`, `.callout`), ignores lines inside fenced code blocks (`` ``` `` or `~~~`), and never adds duplicate buttons.
- Copies the clean plain text of the entire blockquote (no `>` quote markers and no button text).
- Swaps the icon from copy to a green checkmark for 1.5 seconds after copying, and shows a notice if copying fails.
- Keeps the button hidden until you hover or focus the blockquote or button on desktop, and subtly visible on touch and mobile screens.
- Works in both light and dark themes using Obsidian's built-in colors.

## How to use

1. Enable **Blockquote Copy Button** in **Settings → Community plugins**.
2. Open any note in **Reading View** or **Live Preview**.
3. Hover over a blockquote (or tap the button on mobile) and select the copy icon in the top-right corner.

Clicking the copy button in Live Preview does not move your cursor or interfere with editing. There are no settings to configure.

## Installation

### BRAT (Beta Reviewers Auto-update Tester)

1. Install and enable the **BRAT** plugin from Community plugins.
2. Open **Settings → BRAT → Add beta plugin**.
3. Enter `https://github.com/prithvi-1106/blockquote-copy-button` and select **Add plugin**.
4. Enable **Blockquote Copy Button** in **Settings → Community plugins**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Copy those files into your vault at:
   ```text
   <Vault>/.obsidian/plugins/blockquote-copy-button/
   ```
3. Reload Obsidian and enable **Blockquote Copy Button** in **Settings → Community plugins**.

## Development

```bash
npm install
npm run lint
npm run build
```
