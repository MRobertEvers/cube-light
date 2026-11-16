import type { DeckBoard, DeckFormat } from '../models/deck';

/** Boards in the order a Constructed deck's page shows them. */
export const DECK_BOARD_ORDER: readonly DeckBoard[] = ['main', 'side'];

/** Boards of a Commander or Brawl deck: the command zone comes first, as Arena lists it. */
export const COMMANDER_BOARD_ORDER: readonly DeckBoard[] = [
	'commander',
	'main',
	'side'
];

export const DECK_BOARD_LABELS: Record<DeckBoard, string> = {
	main: 'Main board',
	side: 'Sideboard',
	commander: 'Commander'
};

/** The deck's format; decks saved before formats existed are Constructed. */
export function formatOf(deck: { format?: DeckFormat }): DeckFormat {
	return deck.format ?? 'constructed';
}

/** Whether the format builds around a commander (Commander and Brawl). */
export function hasCommanderBoard(format: DeckFormat | undefined): boolean {
	return format === 'commander' || format === 'brawl';
}

/** The boards a deck of this format shows, in order. */
export function boardsForFormat(
	format: DeckFormat | undefined
): readonly DeckBoard[] {
	return hasCommanderBoard(format) ? COMMANDER_BOARD_ORDER : DECK_BOARD_ORDER;
}

/**
 * The boards a deck shows: its format's, plus the commander board when it holds copies
 * (a Commander section was pasted into a Constructed deck, or the format was changed).
 */
export function boardsForDeck(deck: {
	format?: DeckFormat;
	commanders?: readonly unknown[];
}): readonly DeckBoard[] {
	return deck.commanders?.length
		? COMMANDER_BOARD_ORDER
		: boardsForFormat(deck.format);
}

/** The cards a deck has: the main board, and the commanders, which count among a Commander deck's 100. */
export function deckCardCount(deck: {
	deck: { count: number };
	boards: { commander: { count: number } };
}): number {
	return deck.deck.count + deck.boards.commander.count;
}

/** Plain format names, as the deck manager and the room's Deck Type list them. */
export const DECK_FORMAT_LABELS: Record<DeckFormat, string> = {
	constructed: 'Constructed',
	commander: 'Commander',
	brawl: 'Brawl'
};

export const DECK_FORMAT_ORDER: readonly DeckFormat[] = [
	'constructed',
	'commander',
	'brawl'
];

/** The board a card moves to from `board`: the main board and the sideboard swap, and the command zone empties into the main board. */
export function otherBoard(board: DeckBoard): DeckBoard {
	return board === 'main' ? 'side' : 'main';
}

/** Menu text for moving every copy of a card out of `board`. */
export function moveToBoardLabel(board: DeckBoard): string {
	return otherBoard(board) === 'side'
		? 'Move to sideboard'
		: 'Move to main board';
}
