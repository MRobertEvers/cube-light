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
 * under a `Deck` header, then the companion under `Companion` and the rest of the side pile under
 * `Sideboard`, each only when it has cards (torimtg's tmg_deck_write_commander_prints). A
 * Commander deck's Lessons stay under Sideboard, where torimtg's reader still reports them as
 * COMMANDER_SIDEBOARD (903.5e; deck_parse.c flags any Sideboard pile beside a commander), so its
 * check refuses such a deck until torimtg allows a Lessons pile. A deck without commanders writes the main board and then those sections.
 */
export function deckListText(
	deck: Pick<DeckDetail, 'cards' | 'sideboard' | 'commanders' | 'companions'>
): string {
	const commanders = boardLines(deck.commanders ?? []);
	const main = boardLines(deck.cards);
	const companions = boardLines(deck.companions ?? []);
	const side = boardLines(deck.sideboard ?? []);
	const tail: string[] = [];
	if (companions.length > 0) tail.push('', 'Companion', ...companions);
	if (side.length > 0) tail.push('', 'Sideboard', ...side);
	if (commanders.length === 0) {
		if (tail.length === 0) return main.join('\n') + '\n';
		return main.concat(tail).join('\n') + '\n';
	}
	return ['Commander'].concat(commanders, ['', 'Deck'], main, tail).join('\n') + '\n';
}
