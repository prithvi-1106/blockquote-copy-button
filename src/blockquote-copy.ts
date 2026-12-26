import { Notice, setIcon } from 'obsidian';

/** CSS class added to enhanced `<blockquote>` elements in Reading View. */
export const BLOCKQUOTE_CONTAINER_CLASS = 'blockquote-copy-container';

/** CSS class added to blockquote lines in Live Preview. */
export const EDITOR_LINE_CLASS = 'blockquote-copy-editor-line';

/** Data attribute linking all lines of a contiguous blockquote in Live Preview. */
export const EDITOR_BLOCK_ATTR = 'data-bq-copy-id';

/** CSS class applied to the injected copy button. */
export const COPY_BUTTON_CLASS = 'blockquote-copy-button';

/** CSS class toggled on the copy button while showing copy confirmation. */
export const COPIED_CLASS = 'is-copied';

/** CSS class toggled on the Live Preview copy button while its block is hovered. */
export const HOVERED_CLASS = 'is-bq-hovered';

const COPY_FEEDBACK_MS = 1500;

const SKIP_TAGS = new Set(['svg', 'style', 'script']);

const DOUBLE_NEWLINE_TAGS = new Set([
	'p',
	'div',
	'blockquote',
	'ul',
	'ol',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'table',
]);

const SINGLE_NEWLINE_TAGS = new Set(['li', 'tr']);

const CELL_TAGS = new Set(['td', 'th']);

interface TextSegment {
	text: string;
	preserve: boolean;
}

/**
 * Creates a copy icon button with consistent styling and accessibility labels
 * for both Reading View and Live Preview.
 */
export function createCopyButton(doc: Document): HTMLButtonElement {
	const button = doc.createElement('button');
	button.type = 'button';
	button.className = COPY_BUTTON_CLASS;
	button.setAttribute('aria-label', 'Copy blockquote');
	setIcon(button, 'copy');
	return button;
}

/**
 * Extracts clean plain text from a rendered `<blockquote>` element,
 * excluding any injected copy buttons and non-text elements.
 */
export function extractBlockquoteText(blockquote: HTMLElement): string {
	const segments: TextSegment[] = [];

	const pushBreak = (count: number): void => {
		if (segments.length === 0) {
			return;
		}
		segments.push({ text: '\n'.repeat(count), preserve: false });
	};

	const walk = (node: Node): void => {
		if (node.nodeType === Node.TEXT_NODE) {
			const normalized = (node.nodeValue ?? '').replace(/\s+/g, ' ');
			if (normalized.length > 0) {
				segments.push({ text: normalized, preserve: false });
			}
			return;
		}

		if (node.nodeType !== Node.ELEMENT_NODE) {
			return;
		}

		const el = node as HTMLElement;
		const tag = el.localName.toLowerCase();

		if (el.classList.contains(COPY_BUTTON_CLASS) || SKIP_TAGS.has(tag)) {
			return;
		}

		if (tag === 'br') {
			segments.push({ text: '\n', preserve: false });
			return;
		}

		if (tag === 'pre') {
			pushBreak(2);
			const raw = el.textContent ?? '';
			if (raw.length > 0) {
				segments.push({ text: raw, preserve: true });
			}
			pushBreak(2);
			return;
		}

		const isDouble = DOUBLE_NEWLINE_TAGS.has(tag);
		const isSingle = SINGLE_NEWLINE_TAGS.has(tag);

		if (isDouble || isSingle) {
			pushBreak(isDouble ? 2 : 1);
		}

		for (const child of Array.from(el.childNodes)) {
			walk(child);
		}

		if (CELL_TAGS.has(tag) && el.nextElementSibling !== null) {
			segments.push({ text: ' ', preserve: false });
		}

		if (isDouble || isSingle) {
			pushBreak(isDouble ? 2 : 1);
		}
	};

	for (const child of Array.from(blockquote.childNodes)) {
		walk(child);
	}

	// Merge adjacent non-preserved segments so whitespace cleanup never alters <pre> indentation.
	let result = '';
	let buffer = '';

	const flushBuffer = (): void => {
		if (buffer.length === 0) {
			return;
		}
		result += buffer
			.replace(/[ \t]+\n/g, '\n')
			.replace(/\n[ \t]+/g, '\n')
			.replace(/\n{3,}/g, '\n\n');
		buffer = '';
	};

	for (const segment of segments) {
		if (segment.preserve) {
			flushBuffer();
			result += segment.text;
		} else {
			buffer += segment.text;
		}
	}
	flushBuffer();

	return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Manages injected copy buttons and their feedback timers for clean unloading.
 */
export class BlockquoteCopyManager {
	private readonly resetTimers = new Map<HTMLButtonElement, number>();

	/**
	 * Finds all regular Markdown `<blockquote>` elements inside `root` and adds
	 * a copy button to each one, skipping callouts and existing buttons.
	 */
	processContainer(root: HTMLElement): void {
		const candidates: HTMLElement[] = [];

		if (root.localName.toLowerCase() === 'blockquote') {
			candidates.push(root);
		}

		root.querySelectorAll('blockquote').forEach((el) => {
			candidates.push(el);
		});

		for (const blockquote of candidates) {
			this.enhanceBlockquote(blockquote);
		}
	}

	/**
	 * Copies `text` to the clipboard and swaps `button` to a green check icon
	 * for 1.5 seconds. Shows a short notice if copying fails.
	 */
	async copyTextWithFeedback(
		text: string,
		button: HTMLButtonElement,
	): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			new Notice('Failed to copy blockquote.');
			return;
		}

		this.clearTimer(button);

		button.classList.add(COPIED_CLASS);
		button.setAttribute('aria-label', 'Copied');
		setIcon(button, 'check');

		const timerId = window.setTimeout(() => {
			this.resetTimers.delete(button);
			button.classList.remove(COPIED_CLASS);
			button.setAttribute('aria-label', 'Copy blockquote');
			setIcon(button, 'copy');
		}, COPY_FEEDBACK_MS);

		this.resetTimers.set(button, timerId);
	}

	/**
	 * Cancels any pending reset timer associated with `button`.
	 */
	clearTimer(button: HTMLButtonElement): void {
		const existingTimer = this.resetTimers.get(button);
		if (existingTimer !== undefined) {
			window.clearTimeout(existingTimer);
			this.resetTimers.delete(button);
		}
	}

	/**
	 * Removes all Reading View injected copy buttons, host classes, and active
	 * timers from the given documents. Live Preview buttons are removed by
	 * unregistering the CodeMirror extension.
	 */
	cleanupDocuments(documents: Iterable<Document>): void {
		for (const timerId of this.resetTimers.values()) {
			window.clearTimeout(timerId);
		}
		this.resetTimers.clear();

		for (const doc of documents) {
			doc.querySelectorAll(
				`.${BLOCKQUOTE_CONTAINER_CLASS} > .${COPY_BUTTON_CLASS}`,
			).forEach((button) => {
				button.remove();
			});
			doc.querySelectorAll(`.${BLOCKQUOTE_CONTAINER_CLASS}`).forEach(
				(blockquote) => {
					blockquote.classList.remove(BLOCKQUOTE_CONTAINER_CLASS);
				},
			);
		}
	}

	private enhanceBlockquote(blockquote: HTMLElement): void {
		if (blockquote.closest('.callout') !== null) {
			return;
		}

		if (
			blockquote.querySelector(`:scope > .${COPY_BUTTON_CLASS}`) !== null
		) {
			return;
		}

		const button = createCopyButton(blockquote.ownerDocument);

		button.addEventListener('click', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			const text = extractBlockquoteText(blockquote);
			void this.copyTextWithFeedback(text, button);
		});

		blockquote.classList.add(BLOCKQUOTE_CONTAINER_CLASS);
		blockquote.appendChild(button);
	}
}
