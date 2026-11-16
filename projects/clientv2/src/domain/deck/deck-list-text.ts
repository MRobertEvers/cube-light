import type { DeckCardEntry, DeckDetail } from '../models/deck';

function cardLine(card: DeckCardEntry): string {
	return card.setCode ? `${card.count} ${card.name} (${card.setCode})` : `${card.count} ${card.name}`;
}

function boardLines(cards: DeckCardEntry[]): string[] {
	return cards
		.slice()
		.sort((a, b) => a.name.localeCompare(b.name) || a.setCode.localeCompare(b.setCode))
		.map(cardLine);
}

/**
 * The deck as a plain-text list in the common MTG decklist format (`4 Name (SET)`, then a
 * `Sideboard` section), which Paste list, Arena, Moxfield and CubeCobra all read.
 *
 * A deck with commanders writes torimtg's order: a `Commander` section, then the main board
 * under a `Deck` header, then a `Sideboard` section, each only when it has cards. The side board
 * is written under a Companion header: the model has no separate companion board, a Companion
 * section is read into the side board, and torimtg allows a Companion beside a commander where a
 * Sideboard section is a COMMANDER_SIDEBOARD problem. torimtg's rule-903 check then judges the
 * cards itself. A deck without commanders writes exactly what it always has.
 */
export function deckListText(deck: Pick<DeckDetail, 'cards' | 'sideboard' | 'commanders'>): string {
	const commanders = boardLines(deck.commanders ?? []);
	const main = boardLines(deck.cards);
	const side = boardLines(deck.sideboard ?? []);
	if (commanders.length === 0) {
		if (side.length === 0) return main.join('\n') + '\n';
		return main.concat(['', 'Sideboard'], side).join('\n') + '\n';
	}
	const lines = ['Commander'].concat(commanders, ['', 'Deck'], main);
	if (side.length > 0) lines.push('', 'Companion', ...side);
	return lines.join('\n') + '\n';
}
