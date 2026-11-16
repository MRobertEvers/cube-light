import type { TorimtgHost } from '../ports';
import type { DeckApi } from './decks';
import type { DeckDetail, DeckFormat } from '../../domain/models/deck';
import { deckListText } from '../../domain/deck/deck-list-text';
import { formatOf } from '../../domain/deck/boards';
import {
	playOptions,
	type TorimtgDeckCheck,
	type TorimtgGameRequest
} from '../../domain/torimtg/torimtg-play';

/** What a deck needs to be checked and played: its list, its format, its name. */
export type DeckGame = {
	name: string;
	format: DeckFormat;
	decklist: string;
};

/** Plays decks in the ToriMTG game and asks it whether they can be played (torimtg/DESIGN.md §7.2). */
export class PlayApi {
	private readonly decks: Pick<DeckApi, 'get'>;
	private readonly host: TorimtgHost;

	constructor(decks: Pick<DeckApi, 'get'>, host: TorimtgHost) {
		this.decks = decks;
		this.host = host;
	}

	/** Whether this server offers the game. */
	available(): Promise<boolean> {
		return this.host.available();
	}

	/** The deck as the game reads it: `Commander`, `Deck`, `Sideboard` sections as the deck exports them. */
	async deckGame(deckId: string): Promise<DeckGame> {
		const { value: deck } = await this.decks.get(deckId);
		return deckGameOf(deck);
	}

	/**
	 * Checks the deck with the game: Commander and Brawl decks under the format's rules (their `issues`),
	 * Constructed decks for the cards the game cannot play yet. Null when the game cannot be loaded.
	 */
	async check(deckId: string): Promise<TorimtgDeckCheck | null> {
		const game = await this.deckGame(deckId);
		return this.host.check(game.decklist, game.format);
	}

	/** Starts a game of the deck with `players` seats (Commander and Brawl only; Constructed is a duel). */
	async start(deckId: string, players: number, playerName: string): Promise<boolean> {
		const game = await this.deckGame(deckId);
		const request: TorimtgGameRequest = {
			decklist: game.decklist,
			playerName,
			options: playOptions(game.format, players)
		};
		return this.host.start(request);
	}

	stop(): void {
		this.host.stop();
	}

	onGameOver(listener: (resultJson: string) => void): () => void {
		return this.host.onGameOver(listener);
	}
}

/** The game's view of a deck. */
export function deckGameOf(deck: DeckDetail): DeckGame {
	return {
		name: deck.name,
		format: formatOf(deck),
		decklist: deckListText(deck)
	};
}
