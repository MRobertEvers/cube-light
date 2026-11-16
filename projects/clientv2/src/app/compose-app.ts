import { createToriMTGEngine } from '../engine/tori-mtg-engine';
import { OutboxLocalStore } from '../engine/local-store/local-store';
import { IndexedDbDriver } from '../platform/indexeddb/indexeddb-driver';
import { WebCrypto } from '../platform/crypto';
import { BlobUrls } from '../platform/blob-urls';
import { HttpSyncTransport } from '../platform/http/http-sync-transport';
import { InThreadSyncHost } from '../platform/sync/in-thread-sync-host';
import { BrowserPageLifecycle } from '../platform/page-lifecycle';
import { BrowserDevice } from '../platform/device';
import { BrowserReachability } from '../platform/reachability';
import { IndexedDbCardPackStore } from '../platform/card-pack/indexeddb-card-pack-store';
import { IndexedDbCardArtStore } from '../platform/card-art/indexeddb-card-art-store';
import { BrowserCardScanner } from '../platform/card-scanner/browser-card-scanner';
import { WasmNameIndexBuilder } from '../platform/wasm/name-index-builder';
import { API_URI } from '../platform/api-url';
import { mountBodyFrame, TorimtgFrameHost } from '../platform/torimtg/torimtg-frame-host';
import { BannerBlendWorkerClient } from '../workers/banner-blend/banner-blend.client';
import { CardListLintWorkerClient } from '../workers/card-list-lint/card-list-lint.client';
import { ShellWorkerClient } from '../workers/shell/shell.client';
import { configureStore, type StoreType } from '../redux/configure-store';
import { startProjections } from '../redux/projections';
import { loadConnectivity } from '../redux/connectivity/connectivity.thunks';
import { loadCardArtInstalled } from '../redux/card-art/card-art.thunks';
import type { AppDispatch } from '../redux/use-app-dispatch';
import type { BuildInfo } from '../domain/models/build-info';

// Compiled in by tools/vite.mjs from tools/build-info.mjs.
declare const __BUILD_INFO__: BuildInfo;

/**
 * The one place the app's objects are built, so reading this function shows the whole
 * dependency graph. The engine gets platform adapters and worker clients through its
 * ports; Redux gets the engine; React gets only the store.
 */
export function composeApp(): StoreType {
	const offlineShell = new ShellWorkerClient(__BUILD_INFO__);
	offlineShell.start();
	const crypto = new WebCrypto();
	const localStore = new OutboxLocalStore(new IndexedDbDriver('torimtg-v1', indexedDB), crypto);
	const reachability = new BrowserReachability();
	const transport = new HttpSyncTransport(API_URI, localStore, reachability);
	const syncHost = new InThreadSyncHost(localStore, transport, crypto);
	const blobs = new BlobUrls(localStore, syncHost.announce);
	const engine = createToriMTGEngine({
		store: localStore,
		crypto,
		syncHost,
		blobs,
		lifecycle: new BrowserPageLifecycle(),
		device: new BrowserDevice(),
		bannerRenderer: new BannerBlendWorkerClient(),
		cardScanner: new BrowserCardScanner(),
		nameIndexBuilder: new WasmNameIndexBuilder(),
		cardListLinter: new CardListLintWorkerClient(),
		offlineShell,
		reachability,
		cardPack: new IndexedDbCardPackStore(API_URI),
		cardArt: new IndexedDbCardArtStore(API_URI),
		torimtg: new TorimtgFrameHost({
			baseUrl: `${API_URI}/torimtg/`,
			mountFrame: () => mountBodyFrame(document),
			fetchFn: (url, init) => fetch(url, init)
		})
	});
	const store = configureStore(engine);
	const dispatch: AppDispatch = store.dispatch;
	startProjections(dispatch, engine.events);
	dispatch(loadConnectivity());
	void dispatch(loadCardArtInstalled()).catch(() => {});
	return store;
}
