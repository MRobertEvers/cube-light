import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DeckBoard, DeckCardEntry } from '../src/domain/models/deck';
import { deckListText } from '../src/domain/deck/deck-list-text';
import { parseCardList, type ParsedCard } from '../src/domain/card-names/parse-card-list';

/**
 * torimtg's U3 decklist fixtures (torimtg/tests/data/commander_*.txt, copied here unchanged) and
 * what torimtg's own reader makes of each (torimtg/tests/test_deck.c, test_commander): the
 * commander, main and side piles, and the diagnostics it adds. The same files go through
 * cube-light's parser, which must file the same cards in the same piles.
 */
type TorimtgReading = {
	file: string;
	/** deck_parse.c's piles: n_cmdr (at most 2), n_main, n_side. */
	torimtg: { cmdr: number; main: number; side: number; diag?: { kind: string; line: number; count: number } };
	/** Cards the commander pile would hold past torimtg's cap of two, which it drops with TOO_MANY_COMMANDERS. */
	overflow: number;
};

const READINGS: TorimtgReading[] = [
	{ file: 'commander_one.txt', torimtg: { cmdr: 1, main: 60, side: 0 }, overflow: 0 },
	{ file: 'commander_partners.txt', torimtg: { cmdr: 2, main: 80, side: 0 }, overflow: 0 },
	{ file: 'commander_three.txt', torimtg: { cmdr: 2, main: 10, side: 0, diag: { kind: 'TOO_MANY_COMMANDERS', line: 4, count: 1 } }, overflow: 1 },
	{ file: 'commander_arena.txt', torimtg: { cmdr: 1, main: 40, side: 0 }, overflow: 0 },
	{ file: 'commander_sideboard.txt', torimtg: { cmdr: 1, main: 20, side: 2, diag: { kind: 'COMMANDER_SIDEBOARD', line: 8, count: 2 } }, overflow: 0 },
	{ file: 'commander_companion.txt', torimtg: { cmdr: 1, main: 20, side: 1 }, overflow: 0 }
];

function fixture(file: string): string {
	return readFileSync(new URL(`./fixtures/torimtg/${file}`, import.meta.url), 'utf8');
}

function copies(cards: readonly ParsedCard[], board: DeckBoard): number {
	return cards.filter((card) => card.board === board).reduce((total, card) => total + card.count, 0);
}

test('commander_sideboard.txt writes its side board under Companion, so torimtg’s companion rules judge it', () => {
	const parsed = parseCardList(fixture('commander_sideboard.txt'));
	const asEntries = (board: DeckBoard) =>
		parsed.cards.filter((card) => card.board === board).map((card) => entry(card.name, card.count, board));
	const text = deckListText({ commanders: asEntries('commander'), cards: asEntries('main'), sideboard: asEntries('side') });
	assert.match(text, /\n\nCompanion\n2 Counterspell\n$/);
	assert.ok(!/Sideboard/.test(text));
});

for (const reading of READINGS) {
	test(`${reading.file} files the same piles as torimtg's reader`, () => {
		const parsed = parseCardList(fixture(reading.file));
		assert.deepEqual(parsed.errors, []);
		const commanders = copies(parsed.cards, 'commander');
		// torimtg keeps two commanders and reports the rest; cube-light keeps them all for the format check to name.
		assert.equal(Math.min(commanders, 2), reading.torimtg.cmdr);
		assert.equal(commanders - reading.torimtg.cmdr, reading.overflow);
		assert.equal(copies(parsed.cards, 'main'), reading.torimtg.main);
		assert.equal(copies(parsed.cards, 'side'), reading.torimtg.side);
		if (reading.torimtg.diag?.kind === 'COMMANDER_SIDEBOARD') {
			// The sideboard torimtg reports against a commander is cube-light's sideboard.
			assert.equal(copies(parsed.cards, 'side'), reading.torimtg.diag.count);
			assert.ok(commanders > 0);
		}
	});
}

test('the Commander section is its own board, not part of the main deck', () => {
	const parsed = parseCardList('Commander\n1 Ivora, Insatiable Heir\n\nDeck\n2 Island\n');
	assert.deepEqual(
		parsed.cards.map((card) => [card.name, card.board]),
		[
			['Ivora, Insatiable Heir', 'commander'],
			['Island', 'main']
		]
	);
});

test('a Companion section goes to the sideboard, as torimtg reads it', () => {
	const parsed = parseCardList(fixture('commander_companion.txt'));
	assert.deepEqual(
		parsed.cards.map((card) => [card.name, card.board]),
		[
			['Ivora, Insatiable Heir', 'commander'],
			['Island', 'main'],
			['Counterspell', 'side']
		]
	);
});

test('an SB: line inside the Commander section is a sideboard card', () => {
	const parsed = parseCardList('Commander\n1 Mountain\nSB: 1 Island\n');
	assert.deepEqual(
		parsed.cards.map((card) => [card.name, card.board]),
		[
			['Mountain', 'commander'],
			['Island', 'side']
		]
	);
});

test("Arena's About preamble holds no cards", () => {
	const parsed = parseCardList(fixture('commander_arena.txt'));
	assert.deepEqual(parsed.skipped, []);
	assert.equal(parsed.cards.some((card) => /Name Test Commander|About/.test(card.name)), false);
});

test('a list without a Commander or Companion header parses as it always did', () => {
	const parsed = parseCardList('Deck\n4 Lightning Bolt\n20 Mountain\n\nSideboard\n2 Counterspell\n');
	assert.deepEqual(
		parsed.cards.map((card) => [card.name, card.count, card.board]),
		[
			['Lightning Bolt', 4, 'main'],
			['Mountain', 20, 'main'],
			['Counterspell', 2, 'side']
		]
	);
});

function entry(name: string, count: number, board: DeckBoard): DeckCardEntry {
	return { name, count, setCode: '', board, uuid: name, types: '', manaCost: '', image: '', art: '' } as DeckCardEntry;
}

test('a Commander deck exports Commander, then Deck, then Companion, like torimtg writes it', () => {
	const text = deckListText({
		commanders: [entry('Mountain', 1, 'commander'), entry('Island', 1, 'commander')],
		cards: [entry('Lightning Bolt', 1, 'main'), entry('Island', 2, 'main'), entry('Mountain', 2, 'main')],
		sideboard: [entry('Counterspell', 1, 'side')]
	});
	// torimtg/tests/test_deck.c: "Commander\n…\n\nDeck\n…" with the Companion last (cube-light sorts each section by name).
	assert.equal(text, 'Commander\n1 Island\n1 Mountain\n\nDeck\n2 Island\n1 Lightning Bolt\n2 Mountain\n\nCompanion\n1 Counterspell\n');
	assert.equal(text.indexOf('Commander') < text.indexOf('Deck'), true);
	assert.equal(text.indexOf('Deck') < text.indexOf('Companion'), true);
});

test('a Commander deck without a sideboard writes no Sideboard section, and a deck without commanders no Commander', () => {
	const commanderText = deckListText({ commanders: [entry('Mountain', 1, 'commander')], cards: [entry('Island', 2, 'main')] });
	assert.equal(commanderText, 'Commander\n1 Mountain\n\nDeck\n2 Island\n');
	assert.equal(deckListText({ commanders: [], cards: [entry('Island', 2, 'main')] }), '2 Island\n');
});

for (const reading of READINGS) {
	test(`${reading.file} survives write then parse with its piles`, () => {
		const parsed = parseCardList(fixture(reading.file));
		const asEntries = (board: DeckBoard) =>
			parsed.cards.filter((card) => card.board === board).map((card) => ({ ...entry(card.name, card.count, board), setCode: card.setCode ?? '' }));
		const text = deckListText({ commanders: asEntries('commander'), cards: asEntries('main'), sideboard: asEntries('side') });
		const again = parseCardList(text);
		assert.deepEqual(again.errors, []);
		for (const board of ['commander', 'main', 'side'] as const) assert.equal(copies(again.cards, board), copies(parsed.cards, board), board);
	});
}
