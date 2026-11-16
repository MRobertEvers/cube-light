/// <reference lib="webworker" />

/**
 * ShellWorker: the service worker that lets the app start with no network. It serves
 * the built HTML, JavaScript, CSS and static assets from Cache Storage, and card images
 * (deck cards, banner art, the profile picture) once they have been shown. The ToriMTG game's
 * page and scripts (/api/torimtg/) are kept after their first load. No other API
 * request, sync, or saved data passes through it. With the offline card art pack
 * installed, card art it has never shown comes from the pack when the server cannot.
 *
 * It is built with a release (`npm run release`, or `npm run build` for a deployment) and
 * precaches that release. Pages load from the release unless the device is in
 * development mode (ShellWorkerClient.setMode), which loads them from the development
 * server and falls back to the release when the server cannot be reached.
 *
 * With no release built, the dev server serves it with nothing to precache, and every
 * request goes to the network.
 */

import { readCardArt } from '../../platform/card-art/card-art-database';

declare const __PRECACHE__: string[];
declare const __SHELL_PAGE__: string;
declare const __BUILD_ID__: string;
// The release's build info (src/domain/models/build-info.ts); null with no release.
declare const __RELEASE__: unknown;
const worker = self as unknown as ServiceWorkerGlobalScope;
const RELEASED = __PRECACHE__.length > 0;
const SHELL_PREFIX = 'torimtg-shell-';
const SHELL = `${SHELL_PREFIX}${__BUILD_ID__}`;
const STATIC = 'torimtg-static-v1';
const STATIC_LIMIT = 200;
// Everything cached here is addressed by its URL and never changes, so a Vary header
// (the dev server sends `Vary: Origin`, and module scripts carry an Origin that the
// precache requests did not) must not stop a cached copy from answering.
const MATCH: CacheQueryOptions = { ignoreVary: true };
// Card images by Scryfall id and size. They never change, so the first copy serves for good.
const IMAGES = 'torimtg-images-v1';
const IMAGES_LIMIT = 2000;
const CARD_IMAGE = /^\/api\/images\/[a-z_]+\/[0-9a-f-]+\.jpg$/i;
// Height maps of card art (parallax art), made by the server on request. Only a finished map
// (200) is kept; while one is being made the server answers 503, which passes through.
const DEPTH_MAPS = 'torimtg-depth-v1';
const DEPTH_MAPS_LIMIT = 300;
const DEPTH_MAP = /^\/api\/images\/depth\/[0-9a-f-]+\.png$/i;
// The ToriMTG game's page and scripts (served under /api/torimtg/), kept after the first online
// load so the Play page opens offline. torimtg.data, the large download, is stored by the game's
// own page (torimtg_host.js, IndexedDB), so it is not kept here.
const GAME = 'torimtg-game-v1';
const GAME_FILE = /^\/api\/torimtg\/(?:|index\.html|[A-Za-z0-9_.-]+\.(?:js|wasm))$/;
// Written by ShellWorkerClient.setMode; holds 'development' or 'release'.
const SETTINGS = 'torimtg-settings';
const MODE_KEY = '/shell-mode';
// The active worker's release, for the Profile page to show even while running development.
const RELEASE_KEY = '/shell-release';
// How long a page load waits for the development server before using the release.
const DEV_SERVER_TIMEOUT_MS = 4000;

worker.addEventListener('install', (event) => {
	event.waitUntil((async function () {
		if (RELEASED) await (await caches.open(SHELL)).addAll(__PRECACHE__);
		// Take over at once; tabs on the previous build keep loading its chunks from the kept shell.
		await worker.skipWaiting();
	})());
});

worker.addEventListener('activate', (event) => {
	event.waitUntil((async function () {
		await worker.clients.claim();
		if (RELEASED) await (await caches.open(SETTINGS)).put(RELEASE_KEY, new Response(JSON.stringify(__RELEASE__)));
		const keys = await caches.keys();
		const shells = keys.filter((key) => key.startsWith(SHELL_PREFIX) && key !== SHELL);
		// Keep the previous shell for tabs still running it; drop older ones and anything else ours.
		const keep = new Set([SHELL, STATIC, GAME, IMAGES, DEPTH_MAPS, SETTINGS, shells[shells.length - 1]]);
		for (const key of keys) if (key.startsWith('torimtg-') && !keep.has(key)) await caches.delete(key);
	})());
});

worker.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== worker.location.origin) return;
	if (CARD_IMAGE.test(url.pathname)) {
		event.respondWith(cardImage(request, url));
		return;
	}
	if (DEPTH_MAP.test(url.pathname)) {
		event.respondWith(cacheFirst(DEPTH_MAPS, DEPTH_MAPS_LIMIT, request));
		return;
	}
	if (GAME_FILE.test(url.pathname)) {
		event.respondWith(networkFirst(GAME, request));
		return;
	}
	if (url.pathname.startsWith('/api/')) return;
	if (request.mode === 'navigate') {
		if (RELEASED) event.respondWith(page(request));
		return;
	}
	// Everything else a development page loads (/src/, /@vite/, /node_modules/) goes to the server.
	if (!/^\/assets\//.test(url.pathname) && !/\.(png|ico|webmanifest)$/.test(url.pathname)) return;
	event.respondWith((async function () {
		// Any of our caches: a tab still on the previous build loads its chunks from the kept shell.
		const cached = await caches.match(request, MATCH);
		return cached || cacheFirst(STATIC, STATIC_LIMIT, request);
	})());
});

// Card art URLs: /api/images/art_crop/<scryfall id>.jpg, which the art pack is keyed by.
const ART_CROP = /^\/api\/images\/art_crop\/([0-9a-f-]+)\.jpg$/i;

/** A card image from the cache or the server; card art the server cannot give comes from the installed art pack. */
async function cardImage(request: Request, url: URL): Promise<Response> {
	try {
		const response = await cacheFirst(IMAGES, IMAGES_LIMIT, request);
		if (response.ok) return response;
		return (await packedArt(url)) ?? response;
	} catch (error) {
		const art = await packedArt(url);
		if (art) return art;
		throw error;
	}
}

async function packedArt(url: URL): Promise<Response | null> {
	const match = ART_CROP.exec(url.pathname);
	if (!match) return null;
	const art = await readCardArt(match[1].toLowerCase()).catch(() => null);
	return art ? new Response(art, { headers: { 'Content-Type': 'image/webp' } }) : null;
}

/**
 * The cached copy, or the network's, kept for next time; the cache holds the latest `limit`
 * files. Keeping a copy is best effort: storage that is full or unavailable (Safari evicts
 * and caps it) must not keep the network's answer from the page.
 */
async function cacheFirst(name: string, limit: number, request: Request): Promise<Response> {
	const cache = await caches.open(name).catch(() => null);
	const cached = cache ? await cache.match(request, MATCH).catch(() => undefined) : undefined;
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok && cache) {
		try {
			await cache.put(request, response.clone());
			const keys = await cache.keys();
			for (const old of keys.slice(0, -limit)) await cache.delete(old);
		} catch {
			// Not kept: the next request asks the network again.
		}
	}
	return response;
}

/** The network's copy, kept for next time; the kept copy answers when the network cannot (offline). */
async function networkFirst(name: string, request: Request): Promise<Response> {
	try {
		const response = await fetch(request);
		if (response.ok) {
			try {
				await (await caches.open(name)).put(request, response.clone());
			} catch {
				// Not kept: the next load asks the network again.
			}
		}
		return response;
	} catch (error) {
		const cached = await caches.match(request, { ...MATCH, ignoreSearch: true }).catch(() => undefined);
		if (cached) return cached;
		throw error;
	}
}

/** Every route is the same page: the development server's in development mode when it answers, else the release's. */
async function page(request: Request): Promise<Response> {
	if (await developmentMode()) {
		const response = await withinTimeout(fetch(request), DEV_SERVER_TIMEOUT_MS).catch(() => null);
		if (response) return response;
	}
	const shell = await (await caches.open(SHELL)).match(__SHELL_PAGE__, MATCH);
	return shell || fetch(request);
}

async function developmentMode(): Promise<boolean> {
	const saved = await (await caches.open(SETTINGS)).match(MODE_KEY);
	return saved ? (await saved.text()) === 'development' : false;
}

/** The promise's result, or a rejection once `ms` pass; a navigation request cannot take an abort signal. */
function withinTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise(function (resolve, reject) {
		const timer = setTimeout(function () {
			reject(new Error('timed out'));
		}, ms);
		promise.then(
			function (value) {
				clearTimeout(timer);
				resolve(value);
			},
			function (error) {
				clearTimeout(timer);
				reject(error);
			}
		);
	});
}
