import type { AppThunk } from '../thunk';
import type { DeckGame } from '../../engine/api/play';
import type { TorimtgDeckCheck } from '../../domain/torimtg/torimtg-play';

/** What the play page shows before a game: the deck as the game reads it, and whether this server offers the game. */
export type PlayPrepared = { game: DeckGame; available: boolean };

export function readPlayPrepared(deckId: string): AppThunk<Promise<PlayPrepared>> {
	return async function (_dispatch, _getState, engine) {
		const [game, available] = await Promise.all([engine.play.deckGame(deckId), engine.play.available()]);
		return { game, available };
	};
}

/** Asks the game whether the deck can be played. Null when the game cannot be loaded. */
export function checkDeckForPlay(deckId: string): AppThunk<Promise<TorimtgDeckCheck | null>> {
	return function (_dispatch, _getState, engine) {
		return engine.play.check(deckId);
	};
}

/** Opens a game of the deck. False when the game refuses it or cannot be loaded. */
export function startDeckGame(deckId: string, players: number, playerName: string): AppThunk<Promise<boolean>> {
	return function (_dispatch, _getState, engine) {
		return engine.play.start(deckId, players, playerName);
	};
}

/** Closes the game. */
export function stopDeckGame(): AppThunk<void> {
	return function (_dispatch, _getState, engine) {
		engine.play.stop();
	};
}

/** Calls `listener` with each finished game's result JSON. Returns a stop function. */
export function watchGameOver(listener: (resultJson: string) => void): AppThunk<() => void> {
	return function (_dispatch, _getState, engine) {
		return engine.play.onGameOver(listener);
	};
}
