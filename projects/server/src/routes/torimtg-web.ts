import express, { Router } from 'express';
import fs from 'fs';

/**
 * The ToriMTG game's web build (torimtg/web/README.md: `index.html`, `torimtg_host.js`,
 * `torimtg.js`, `torimtg.wasm`, `torimtg.data` and the face worker), served at `/torimtg/` from
 * the folder `TORIMTG_WEB_DIR` names (the `build_web/` of a torimtg checkout). The client plays
 * a deck in a frame on that page (torimtg/DESIGN.md §7.2). Without the folder every request
 * is a 404, which is how the client learns this server does not offer the game.
 *
 * The files are the game's own code and its card kit, the same for everyone, so they are public
 * like card images. The build is single-threaded: it needs no cross-origin isolation headers.
 */
export function createRoutesTorimtgWeb(directory: string | undefined): Router {
	const app = Router();
	if (!directory || !fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return app;
	app.use(
		'/torimtg',
		express.static(directory, {
			index: false,
			// A new build replaces the files under their names; the browser keeps its own copy of the
			// large ones (the game stores them) and asks again whether they changed.
			cacheControl: true,
			maxAge: 0,
			setHeaders: (res, file) => {
				if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
				else if (file.endsWith('.data')) res.setHeader('Content-Type', 'application/octet-stream');
			}
		})
	);
	return app;
}
