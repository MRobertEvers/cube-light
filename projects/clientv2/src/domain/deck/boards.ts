import type { DeckBoard, DeckFormat } from '../models/deck';

/** Boards in the order a Constructed deck's page shows them. */
export const DECK_BOARD_ORDER: readonly DeckBoard[] = ['main', 'side'];

/** Boards of a Commander or Brawl deck: the command zone comes first, as Arena lists it. */
export const COMMANDER_BOARD_ORDER: readonly DeckBoard[] = ['commander', 'main', 'side'];

/** A Commander deck that holds a companion shows it before the sideboard, as torimtg's export orders them. */
export const COMMANDER_COMPANION_BOARD_ORDER: readonly DeckBoard[] = [
	'commander',
	'main',
	'companion',
	'side'
];

/** A Constructed deck that holds a companion shows it beside the sideboard. */
const COMPANION_BOARD_ORDER: readonly DeckBoard[] = ['main', 'companion', 'side'];

export const DECK_BOARD_LABELS: Record<DeckBoard, string> = {
	main: 'Main board',
	side: 'Sideboard',
	commander: 'Commander',
	companion: 'Companion'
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
 * (a Commander section was pasted into a Constructed deck, or the format was changed) and the
 * companion board when it holds copies.
 */
export function boardsForDeck(deck: {
	format?: DeckFormat;
	commanders?: readonly unknown[];
	companions?: readonly unknown[];
}): readonly DeckBoard[] {
	const hasCompanion = (deck.companions?.length ?? 0) > 0;
	if (deck.commanders?.length) {
		return hasCompanion ? COMMANDER_COMPANION_BOARD_ORDER : COMMANDER_BOARD_ORDER;
	}
	const boards = boardsForFormat(deck.format);
	if (!hasCompanion) return boards;
	return hasCommanderBoard(deck.format) ? COMMANDER_COMPANION_BOARD_ORDER : COMPANION_BOARD_ORDER;
}

/** The boards to show for grouped cards with no format at hand: those that hold cards, in their order. */
export function boardsHolding(boards: {
	commander: { count: number };
	companion: { count: number };
}): readonly DeckBoard[] {
	const hasCompanion = boards.companion.count > 0;
	if (boards.commander.count > 0) {
		return hasCompanion ? COMMANDER_COMPANION_BOARD_ORDER : COMMANDER_BOARD_ORDER;
	}
	return hasCompanion ? COMPANION_BOARD_ORDER : DECK_BOARD_ORDER;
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

/** The board a card moves to from `board`: the main board and the sideboard swap, the command zone empties into the main board, and the companion goes back to the sideboard. */
export function otherBoard(board: DeckBoard): DeckBoard {
	return board === 'main' || board === 'companion' ? 'side' : 'main';
}

/** Menu text for moving every copy of a card out of `board`. */
export function moveToBoardLabel(board: DeckBoard): string {
	return otherBoard(board) === 'side'
		? 'Move to sideboard'
		: 'Move to main board';
}
