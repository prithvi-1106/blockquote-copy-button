import { Extension, Range, Text } from '@codemirror/state';
import {
	Decoration,
	DecorationSet,
	EditorView,
	PluginValue,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
} from '@codemirror/view';
import { editorLivePreviewField } from 'obsidian';
import {
	BlockquoteCopyManager,
	COPY_BUTTON_CLASS,
	createCopyButton,
	EDITOR_BLOCK_ATTR,
	EDITOR_LINE_CLASS,
	HOVERED_CLASS,
} from './blockquote-copy';

const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/;
const QUOTE_LINE_RE = /^[ \t]{0,3}>/;
const CALLOUT_RE = /^[ \t]{0,3}>[ \t]*\[![^\]]+\]/;
const LEADING_QUOTE_MARKERS_RE = /^(?:[ \t]{0,3}> ?)+/;

interface BlockquoteBlock {
	startLine: number;
	endLine: number;
	firstLineTo: number;
}

/**
 * Strips leading Markdown blockquote markers (`>`) and optional space from a line.
 */
export function stripQuoteMarkers(lineText: string): string {
	return lineText.replace(LEADING_QUOTE_MARKERS_RE, '');
}

/**
 * Scans the full document for contiguous regular Markdown blockquote blocks,
 * ignoring fenced code blocks and skipping Obsidian callouts.
 */
export function findBlockquoteBlocks(doc: Text): BlockquoteBlock[] {
	const blocks: BlockquoteBlock[] = [];

	let inFence = false;
	let fenceChar = '';
	let fenceLength = 0;

	let blockStartLine = -1;
	let blockFirstLineText = '';
	let blockFirstLineTo = 0;

	let lineNumber = 0;
	let offset = 0;

	const flushBlock = (endLine: number): void => {
		if (blockStartLine === -1) {
			return;
		}
		if (!CALLOUT_RE.test(blockFirstLineText)) {
			blocks.push({
				startLine: blockStartLine,
				endLine,
				firstLineTo: blockFirstLineTo,
			});
		}
		blockStartLine = -1;
		blockFirstLineText = '';
		blockFirstLineTo = 0;
	};

	const iter = doc.iterLines();
	while (!iter.next().done) {
		lineNumber += 1;
		const lineText = iter.value;
		const lineEnd = offset + lineText.length;

		if (inFence) {
			const closeMatch = FENCE_CLOSE_RE.exec(lineText);
			const marker = closeMatch?.[1];
			if (
				marker !== undefined &&
				marker[0] === fenceChar &&
				marker.length >= fenceLength
			) {
				inFence = false;
				fenceChar = '';
				fenceLength = 0;
			}
			offset = lineEnd + 1;
			continue;
		}

		const openMatch = FENCE_OPEN_RE.exec(lineText);
		const openMarker = openMatch?.[1];
		if (openMarker !== undefined) {
			flushBlock(lineNumber - 1);
			inFence = true;
			fenceChar = openMarker[0] ?? '';
			fenceLength = openMarker.length;
			offset = lineEnd + 1;
			continue;
		}

		if (QUOTE_LINE_RE.test(lineText)) {
			if (blockStartLine === -1) {
				blockStartLine = lineNumber;
				blockFirstLineText = lineText;
				blockFirstLineTo = lineEnd;
			}
		} else {
			flushBlock(lineNumber - 1);
		}

		offset = lineEnd + 1;
	}

	flushBlock(lineNumber);
	return blocks;
}

/**
 * Extracts clean plain text for the contiguous blockquote block containing `pos`.
 */
export function extractBlockquoteBlockText(doc: Text, pos: number): string {
	const safePos = Math.max(0, Math.min(pos, doc.length));
	const originLine = doc.lineAt(safePos).number;

	let start = originLine;
	while (start > 1 && QUOTE_LINE_RE.test(doc.line(start - 1).text)) {
		start -= 1;
	}

	let end = originLine;
	while (end < doc.lines && QUOTE_LINE_RE.test(doc.line(end + 1).text)) {
		end += 1;
	}

	const lines: string[] = [];
	for (let lineNum = start; lineNum <= end; lineNum += 1) {
		lines.push(stripQuoteMarkers(doc.line(lineNum).text));
	}

	return lines.join('\n').replace(/^\n+|\n+$/g, '');
}

class BlockquoteCopyWidget extends WidgetType {
	constructor(
		private readonly startLine: number,
		private readonly copyManager: BlockquoteCopyManager,
		private readonly isInitiallyHovered: boolean,
	) {
		super();
	}

	override eq(other: WidgetType): boolean {
		return (
			other instanceof BlockquoteCopyWidget &&
			other.startLine === this.startLine
		);
	}

	override toDOM(view: EditorView): HTMLElement {
		const button = createCopyButton(view.dom.ownerDocument);
		button.setAttribute(EDITOR_BLOCK_ATTR, String(this.startLine));

		if (this.isInitiallyHovered) {
			button.classList.add(HOVERED_CLASS);
		}

		button.addEventListener('mousedown', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
		});

		button.addEventListener('click', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();

			const pos = view.posAtDOM(button);
			const text = extractBlockquoteBlockText(view.state.doc, pos);
			void this.copyManager.copyTextWithFeedback(text, button);
		});

		return button;
	}

	override destroy(dom: HTMLElement): void {
		if (dom.instanceOf(HTMLButtonElement)) {
			this.copyManager.clearTimer(dom);
		}
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

class BlockquoteCopyViewPlugin implements PluginValue {
	decorations: DecorationSet;
	private hoveredBlockId: string | null = null;

	private readonly handleMouseOver = (event: MouseEvent): void => {
		const targetWin = this.view.dom.ownerDocument.defaultView;
		const target =
			targetWin !== null && event.target instanceof targetWin.Element
				? event.target
				: null;
		const line = target?.closest<HTMLElement>(
			`.${EDITOR_LINE_CLASS}[${EDITOR_BLOCK_ATTR}]`,
		);
		const blockId = line?.getAttribute(EDITOR_BLOCK_ATTR) ?? null;
		this.setHoveredBlock(blockId);
	};

	private readonly handleMouseLeave = (): void => {
		this.setHoveredBlock(null);
	};

	constructor(
		private readonly view: EditorView,
		private readonly copyManager: BlockquoteCopyManager,
	) {
		this.decorations = this.buildDecorations(view);
		this.view.contentDOM.addEventListener('mouseover', this.handleMouseOver);
		this.view.contentDOM.addEventListener(
			'mouseleave',
			this.handleMouseLeave,
		);
	}

	update(update: ViewUpdate): void {
		const livePreviewChanged =
			update.startState.field(editorLivePreviewField, false) !==
			update.state.field(editorLivePreviewField, false);

		if (update.docChanged || update.viewportChanged || livePreviewChanged) {
			this.decorations = this.buildDecorations(update.view);
		}
	}

	destroy(): void {
		this.view.contentDOM.removeEventListener(
			'mouseover',
			this.handleMouseOver,
		);
		this.view.contentDOM.removeEventListener(
			'mouseleave',
			this.handleMouseLeave,
		);
		this.setHoveredBlock(null);
	}

	private setHoveredBlock(blockId: string | null): void {
		if (blockId === this.hoveredBlockId) {
			return;
		}

		if (this.hoveredBlockId !== null) {
			this.view.contentDOM
				.querySelectorAll<HTMLButtonElement>(
					`button.${COPY_BUTTON_CLASS}[${EDITOR_BLOCK_ATTR}="${this.hoveredBlockId}"]`,
				)
				.forEach((button) => {
					button.classList.remove(HOVERED_CLASS);
				});
		}

		this.hoveredBlockId = blockId;

		if (this.hoveredBlockId !== null) {
			this.view.contentDOM
				.querySelectorAll<HTMLButtonElement>(
					`button.${COPY_BUTTON_CLASS}[${EDITOR_BLOCK_ATTR}="${this.hoveredBlockId}"]`,
				)
				.forEach((button) => {
					button.classList.add(HOVERED_CLASS);
				});
		}
	}

	private buildDecorations(view: EditorView): DecorationSet {
		const isLivePreview = view.state.field(editorLivePreviewField, false);
		if (!isLivePreview) {
			this.hoveredBlockId = null;
			return Decoration.none;
		}

		const doc = view.state.doc;
		const vpFromLine = doc.lineAt(view.viewport.from).number;
		const vpToLine = doc.lineAt(view.viewport.to).number;
		const blocks = findBlockquoteBlocks(doc);

		const ranges: Range<Decoration>[] = [];

		for (const block of blocks) {
			if (block.endLine < vpFromLine || block.startLine > vpToLine) {
				continue;
			}

			const blockId = String(block.startLine);
			const visibleStart = Math.max(block.startLine, vpFromLine);
			const visibleEnd = Math.min(block.endLine, vpToLine);

			for (let lineNum = visibleStart; lineNum <= visibleEnd; lineNum += 1) {
				const line = doc.line(lineNum);
				ranges.push(
					Decoration.line({
						attributes: {
							class: EDITOR_LINE_CLASS,
							[EDITOR_BLOCK_ATTR]: blockId,
						},
					}).range(line.from),
				);
			}

			if (block.startLine >= vpFromLine && block.startLine <= vpToLine) {
				ranges.push(
					Decoration.widget({
						widget: new BlockquoteCopyWidget(
							block.startLine,
							this.copyManager,
							this.hoveredBlockId === blockId,
						),
						side: 1,
					}).range(block.firstLineTo),
				);
			}
		}

		return Decoration.set(ranges, true);
	}
}

/**
 * Creates a CodeMirror 6 extension that adds hover copy buttons to regular
 * Markdown blockquotes in Obsidian Live Preview (leaving Source Mode untouched).
 */
export function createLivePreviewExtension(
	copyManager: BlockquoteCopyManager,
): Extension {
	return ViewPlugin.define(
		(view) => new BlockquoteCopyViewPlugin(view, copyManager),
		{
			decorations: (value) => value.decorations,
		},
	);
}
