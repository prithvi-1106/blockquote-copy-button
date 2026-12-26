import { MarkdownView, Plugin } from 'obsidian';
import { BlockquoteCopyManager } from './blockquote-copy';

/**
 * Adds a hover copy button to regular Markdown blockquotes in Reading View.
 */
export default class BlockquoteCopyButtonPlugin extends Plugin {
	private readonly copyManager = new BlockquoteCopyManager();

	onload(): void {
		this.registerMarkdownPostProcessor((el) => {
			this.copyManager.processContainer(el);
		});

		this.app.workspace.onLayoutReady(() => {
			this.enhanceOpenViews();
		});
	}

	onunload(): void {
		const documents = new Set<Document>([document]);
		this.app.workspace.iterateAllLeaves((leaf) => {
			documents.add(leaf.view.containerEl.ownerDocument);
		});
		this.copyManager.cleanupDocuments(documents);
	}

	private enhanceOpenViews(): void {
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				this.copyManager.processContainer(
					leaf.view.previewMode.containerEl,
				);
			}
		});
	}
}
