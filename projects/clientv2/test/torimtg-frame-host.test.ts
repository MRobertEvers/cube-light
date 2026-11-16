import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	HIDDEN_FRAME_STYLE,
	SHOWN_FRAME_STYLE,
	TorimtgFrameHost,
	type TorimtgFrameElement,
	type TorimtgFrameWindow
} from '../src/platform/torimtg/torimtg-frame-host';
import type { TorimtgDeckCheck } from '../src/domain/torimtg/torimtg-play';

const CHECK: TorimtgDeckCheck = { ok: true, main: 60, side: 0, problems: [] };

type Calls = { checks: Array<[string, string | undefined]>; starts: Array<[string, string, unknown]> };

/** The game's page: its exports record what they are called with. */
function fakeFrame(readyAfter: number, runtime: 'started' | 'later' = 'started') {
	const calls: Calls = { checks: [], starts: [] };
	const listeners = new Map<string, Set<(event: Event) => void>>();
	let polls = 0;
	// The exports exist from the wasm's instantiation; the runtime (and main) starts later.
	const Module: NonNullable<TorimtgFrameWindow['Module']> = { _torimtg_host_start: () => 1, calledRun: runtime === 'started' };
	const win: TorimtgFrameWindow = {
		torimtg: {
			check: (decklist, format) => {
				calls.checks.push([decklist, format]);
				return CHECK;
			},
			start: (decklist, name, options) => {
				calls.starts.push([decklist, name, options]);
				return 1;
			}
		},
		Module,
		addEventListener: (type, listener) => {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)!.add(listener);
		},
		removeEventListener: (type, listener) => {
			listeners.get(type)?.delete(listener);
		}
	};
	const frame = {
		src: '',
		title: '',
		style: { cssText: '' },
		removed: false,
		attributes: {} as Record<string, string>,
		get contentWindow() {
			polls += 1;
			return polls > readyAfter ? win : ({ addEventListener() {}, removeEventListener() {} } as TorimtgFrameWindow);
		},
		setAttribute(name: string, value: string) {
			this.attributes[name] = value;
		},
		remove() {
			this.removed = true;
		}
	};
	return { frame, calls, listeners, Module };
}

function host(frames: Array<ReturnType<typeof fakeFrame>>, fetchOk = true, loadTimeoutMs = 10_000) {
	let clock = 0;
	const fetched: Array<[string, string | undefined]> = [];
	let mounted = 0;
	const instance = new TorimtgFrameHost({
		baseUrl: '/api/torimtg/',
		mountFrame: () => frames[mounted++].frame as unknown as TorimtgFrameElement,
		fetchFn: async (url, init) => {
			fetched.push([url, init?.method]);
			return { ok: fetchOk };
		},
		loadTimeoutMs,
		pollMs: 100,
		sleep: async (ms) => {
			clock += ms;
			await new Promise((resolve) => setImmediate(resolve));
		},
		now: () => clock
	});
	return { instance, fetched };
}

test('the game is available when the server has its build', async () => {
	const { instance, fetched } = host([]);
	assert.equal(await instance.available(), true);
	assert.deepEqual(fetched, [['/api/torimtg/torimtg.wasm', 'HEAD']]);
	const missing = host([], false);
	assert.equal(await missing.instance.available(), false);
});

test('a check waits for the game to load, then asks it under the deck’s format', async () => {
	const page = fakeFrame(3);
	const { instance } = host([page]);
	assert.deepEqual(await instance.check('Commander\n1 X\n', 'commander'), CHECK);
	assert.equal(page.frame.src, '/api/torimtg/index.html?server=0&arena=0&scryfall=0');
	assert.equal(page.frame.style.cssText, HIDDEN_FRAME_STYLE);
	assert.deepEqual(page.calls.checks, [['Commander\n1 X\n', 'commander']]);
	await instance.check('4 Island\n', 'constructed');
	assert.deepEqual(page.calls.checks[1], ['4 Island\n', undefined]);
});

test('starting a game shows the frame, passes the options, and stopping removes it', async () => {
	const page = fakeFrame(0);
	const { instance } = host([page]);
	const started = await instance.start({ decklist: 'Deck\n', playerName: 'Matthew', options: { format: 'brawl', players: 2 } });
	assert.equal(started, true);
	assert.deepEqual(page.calls.starts, [['Deck\n', 'Matthew', { format: 'brawl', players: 2 }]]);
	assert.equal(page.frame.style.cssText, SHOWN_FRAME_STYLE);
	instance.stop();
	assert.equal(page.frame.removed, true);
});

test('a constructed game starts with no options', async () => {
	const page = fakeFrame(0);
	const { instance } = host([page]);
	await instance.start({ decklist: 'Deck\n', playerName: '', options: null });
	assert.equal(page.calls.starts[0][2], undefined);
});

test('the game-over result reaches the listeners until they stop', async () => {
	const page = fakeFrame(0);
	const { instance } = host([page]);
	const results: string[] = [];
	const stop = instance.onGameOver((json) => results.push(json));
	await instance.check('x', 'constructed');
	const fire = (detail: unknown) => page.listeners.get('torimtg-game-over')!.forEach((listener) => listener({ detail } as unknown as Event));
	fire('{"winner":0}');
	fire(42);
	assert.deepEqual(results, ['{"winner":0}']);
	stop();
	fire('{"winner":1}');
	assert.deepEqual(results, ['{"winner":0}']);
});

test('a game that never loads, or a server without it, answers null and leaves nothing mounted', async () => {
	const slow = fakeFrame(1_000_000);
	const { instance } = host([slow], true, 1000);
	assert.equal(await instance.check('x', 'constructed'), null);
	assert.equal(slow.frame.removed, true);
	const none = host([], false);
	assert.equal(await none.instance.check('x', 'constructed'), null);
	assert.equal(await none.instance.start({ decklist: 'x', playerName: '', options: null }), false);
});

test('the game counts as ready only after its runtime has started, not when the exports first appear', async () => {
	const page = fakeFrame(0, 'later');
	const { instance } = host([page]);
	let answered = false;
	const pending = instance.check('Commander\n1 X\n', 'commander').then((check) => {
		answered = true;
		return check;
	});
	// The wasm has instantiated, but main has not run: no check is sent yet.
	for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(page.calls.checks, []);
	assert.equal(answered, false);
	page.Module.onRuntimeInitialized?.();
	assert.deepEqual(await pending, CHECK);
	assert.equal(page.calls.checks.length, 1);
});

test('available falls back to the kept page when the network fails, and says no when it is not there either', async () => {
	const fetched: string[] = [];
	const offlineKept = new TorimtgFrameHost({
		baseUrl: '/api/torimtg/',
		mountFrame: () => {
			throw new Error('no frame');
		},
		fetchFn: async (url, init) => {
			fetched.push(`${init?.method ?? 'GET'} ${url}`);
			if (init?.method === 'HEAD') throw new Error('offline');
			return { ok: true };
		}
	});
	assert.equal(await offlineKept.available(), true);
	assert.deepEqual(fetched, ['HEAD /api/torimtg/torimtg.wasm', 'GET /api/torimtg/index.html']);
	const offlineNothing = new TorimtgFrameHost({
		baseUrl: '/api/torimtg/',
		mountFrame: () => {
			throw new Error('no frame');
		},
		fetchFn: async () => {
			throw new Error('offline');
		}
	});
	assert.equal(await offlineNothing.available(), false);
});

test('a load stopped while it was running does not tear down the load that replaced it', async () => {
	const first = fakeFrame(1_000_000);
	const second = fakeFrame(0);
	let clock = 0;
	let mounted = 0;
	const frames = [first, second];
	const instance = new TorimtgFrameHost({
		baseUrl: '/api/torimtg/',
		mountFrame: () => frames[mounted++].frame as unknown as TorimtgFrameElement,
		fetchFn: async () => ({ ok: true }),
		loadTimeoutMs: 10_000,
		pollMs: 100,
		sleep: async (ms) => {
			clock += ms;
			await new Promise((resolve) => setImmediate(resolve));
		},
		now: () => clock
	});
	const stale = instance.check('x', 'constructed');
	await new Promise((resolve) => setImmediate(resolve));
	instance.stop();
	assert.equal(first.frame.removed, true);
	assert.deepEqual(await instance.check('y', 'constructed'), CHECK);
	assert.equal(await stale, null);
	assert.equal(second.frame.removed, false);
	assert.equal(second.calls.checks.length, 1);
});
