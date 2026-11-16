import type { TorimtgHost } from '../../engine/ports';
import type { DeckFormat } from '../../domain/models/deck';
import type {
	TorimtgDeckCheck,
	TorimtgGameRequest
} from '../../domain/torimtg/torimtg-play';

/** What the host page's `window.torimtg` offers (torimtg/web/torimtg_host.js). */
export type TorimtgPageApi = {
	check(decklist: string, format?: string): TorimtgDeckCheck | null;
	start(decklist: string, name: string, options?: unknown): number;
};

/** The pieces of the game's page this adapter reads. */
export type TorimtgFrameWindow = {
	torimtg?: TorimtgPageApi;
	Module?: { _torimtg_host_start?: unknown; calledRun?: unknown; onRuntimeInitialized?: () => void };
	addEventListener(type: string, listener: (event: Event) => void): void;
	removeEventListener(type: string, listener: (event: Event) => void): void;
};

/** The iframe, as far as this adapter needs it. */
export type TorimtgFrameElement = {
	src: string;
	title: string;
	style: { cssText: string };
	readonly contentWindow: TorimtgFrameWindow | null;
	setAttribute(name: string, value: string): void;
	remove(): void;
};

export type TorimtgFrameHostOptions = {
	/** Where the game's build is served, with a trailing slash. */
	baseUrl: string;
	/** Appends a new iframe to the page. */
	mountFrame: () => TorimtgFrameElement;
	fetchFn: (url: string, init?: { method: string }) => Promise<{ ok: boolean }>;
	/** How long the game may take to load before it counts as unavailable. */
	loadTimeoutMs?: number;
	pollMs?: number;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
};

/** The game's page, kept out of sight until a game is on, and out of the way (not `display: none`) so its canvas keeps running. */
export const HIDDEN_FRAME_STYLE =
	'position:fixed;left:-10px;top:-10px;width:1px;height:1px;opacity:0;pointer-events:none;border:0;';
/** A game in progress: the whole window, under the page's own controls. */
export const SHOWN_FRAME_STYLE =
	'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:900;background:#05070c;';

/**
 * Runs the game in an iframe on the page torimtg's build ships (`index.html`, standalone: no
 * torimtgd server, no Arena cache), the way torimtg/DESIGN.md §7.2 has the app embed it. The
 * build is served by this site's server (`/api/torimtg/`), so the frame is same-origin and
 * the page's exports (`window.torimtg`) are called directly. Closing the game removes the
 * frame, which frees the wasm heap; the next use loads it again from the browser's stored downloads.
 */
export class TorimtgFrameHost implements TorimtgHost {
	private readonly options: TorimtgFrameHostOptions;
	private frame: TorimtgFrameElement | null = null;
	private loading: Promise<TorimtgFrameWindow | null> | null = null;
	private offered: Promise<boolean> | null = null;
	private readonly listeners = new Set<(resultJson: string) => void>();
	private detachGameOver: (() => void) | null = null;

	constructor(options: TorimtgFrameHostOptions) {
		this.options = options;
	}

	available(): Promise<boolean> {
		if (!this.offered) {
			const { baseUrl, fetchFn } = this.options;
			// A network failure falls back to the game's page, which the shell worker keeps after the
			// first load and answers offline; a server that answers "not found" does not have the game.
			this.offered = fetchFn(`${baseUrl}torimtg.wasm`, { method: 'HEAD' }).then(
				(response) => response.ok,
				() => fetchFn(`${baseUrl}index.html`).then((response) => response.ok, () => false)
			);
			// A failure is not remembered: the server may come back.
			void this.offered.then((ok) => {
				if (!ok) this.offered = null;
			});
		}
		return this.offered;
	}

	async check(decklist: string, format: DeckFormat): Promise<TorimtgDeckCheck | null> {
		const win = await this.window();
		if (!win?.torimtg) return null;
		try {
			return win.torimtg.check(decklist, format === 'constructed' ? undefined : format) ?? null;
		} catch {
			return null;
		}
	}

	async start(request: TorimtgGameRequest): Promise<boolean> {
		const win = await this.window();
		if (!win?.torimtg || !this.frame) return false;
		let pushed = 0;
		try {
			pushed = win.torimtg.start(request.decklist, request.playerName, request.options ?? undefined);
		} catch {
			pushed = 0;
		}
		if (!pushed) return false;
		this.frame.style.cssText = SHOWN_FRAME_STYLE;
		return true;
	}

	stop(): void {
		this.detachGameOver?.();
		this.detachGameOver = null;
		this.frame?.remove();
		this.frame = null;
		this.loading = null;
	}

	onGameOver(listener: (resultJson: string) => void): () => void {
		this.listeners.add(listener);
		if (this.frame?.contentWindow) this.attachGameOver(this.frame.contentWindow);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** The game's window once its build has loaded; null when it did not within the time allowed. */
	private window(): Promise<TorimtgFrameWindow | null> {
		if (!this.loading) {
			const loading: Promise<TorimtgFrameWindow | null> = this.load().then((win) => {
				// A load that was stopped meanwhile (and maybe replaced by a new one) tears nothing down.
				if (!win && this.loading === loading) this.stop();
				return win;
			});
			this.loading = loading;
		}
		return this.loading;
	}

	private async load(): Promise<TorimtgFrameWindow | null> {
		if (!(await this.available())) return null;
		const { baseUrl, mountFrame, loadTimeoutMs = 180_000, pollMs = 250, sleep = defaultSleep, now = Date.now } = this.options;
		const frame = mountFrame();
		frame.title = 'ToriMTG';
		frame.setAttribute('allow', 'fullscreen; autoplay');
		frame.style.cssText = HIDDEN_FRAME_STYLE;
		frame.src = `${baseUrl}index.html?server=0&arena=0&scryfall=0`;
		this.frame = frame;
		const started = now();
		let runtimeStarted = false;
		let hooked: unknown = null;
		while (now() - started < loadTimeoutMs) {
			if (this.frame !== frame) return null;
			const win = frame.contentWindow;
			// Hook the runtime's start where the page has not run it yet; `calledRun` covers a start already past.
			const module = safely(() => win?.Module);
			if (module && hooked !== module) {
				hooked = module;
				const previous = module.onRuntimeInitialized;
				module.onRuntimeInitialized = () => {
					runtimeStarted = true;
					previous?.();
				};
			}
			// The exports exist as soon as the wasm instantiates, before its data arrives and before
			// main has set up the game's bus and card arena. The runtime start and main run in one
			// step, so once either signal shows, no poll can see the game half set up.
			if (readyWindow(win, runtimeStarted)) {
				this.attachGameOver(win);
				return win;
			}
			await sleep(pollMs);
		}
		return null;
	}

	private attachGameOver(win: TorimtgFrameWindow): void {
		this.detachGameOver?.();
		const listener = (event: Event) => {
			const detail = (event as CustomEvent<unknown>).detail;
			if (typeof detail !== 'string') return;
			for (const callback of Array.from(this.listeners)) callback(detail);
		};
		win.addEventListener('torimtg-game-over', listener);
		this.detachGameOver = () => win.removeEventListener('torimtg-game-over', listener);
	}
}

function safely<T>(read: () => T): T | undefined {
	try {
		return read();
	} catch {
		// Still loading, or not this site's page.
		return undefined;
	}
}

function readyWindow(win: TorimtgFrameWindow | null, runtimeStarted: boolean): win is TorimtgFrameWindow {
	try {
		return (
			!!win &&
			!!win.torimtg &&
			typeof win.Module?._torimtg_host_start === 'function' &&
			(runtimeStarted || win.Module.calledRun === true)
		);
	} catch {
		// Still loading, or not this site's page.
		return false;
	}
}

function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** An iframe appended to the page's body. */
export function mountBodyFrame(doc: Document): TorimtgFrameElement {
	const frame = doc.createElement('iframe');
	doc.body.appendChild(frame);
	return frame as unknown as TorimtgFrameElement;
}
