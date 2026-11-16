import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AggregateState } from '@torimtg/core';
import { projectQuery } from '../src/engine/core/projections';
import type { CardCatalog } from '../src/engine/core/card-catalog';
import { groupDeck } from '../src/domain/deck/grouping';
import { applySteps, countEdits, printingCounts } from '../src/domain/deck/card-steps';
import { boardsForDeck, boardsForFormat, deckCardCount, formatOf } from '../src/domain/deck/boards';
import { boardOf, cardEdit } from '../src/engine/api/cards';
import type { DeckDetail } from '../src/domain/models/deck';

const at = '2026-11-15T00:00:00.000Z';

function printing(uuid: string, name: string, manaCost: string, types: string) {
	return { uuid, printing: { uuid, name, setCode: 'TST', setName: null, image: null, art: `art-${uuid}` }, overview: { uuid, name, manaCost, types, setCode: 'TST', image: '', art: `art-${uuid}`, text: '', legalities: {} } };
}

const cards = {
	'ivora': printing('ivora', 'Ivora, Insatiable Heir', '{1}{U}{R}', 'Legendary Creature'),
	'island': printing('island', 'Island', '', 'Basic Land'),
	'bolt': printing('bolt', 'Lightning Bolt', '{R}', 'Instant')
} as unknown as CardCatalog;

function deckState(extra: Record<string, unknown>): AggregateState {
	return { id: 'deck_commandercommand', kind: 'deck', deleted: false, createdAt: at, updatedAt: at, name: 'Ivora', cards: { island: 20, bolt: 1 }, art: null, bannerCardUuid: null, palette: null, bannerCrop: null, topStyle: 'card', bannerBlend: null, ...extra } as AggregateState;
}

function project<T>(state: AggregateState, query: Parameters<typeof projectQuery>[4]): T {
	return projectQuery({ states: [state] } as never, cards, {} as never, { url: (id: string) => id } as never, query) as T;
}

test('a Commander deck reads back with its commander board, its format and its commander as art', () => {
	const detail = project<DeckDetail>(deckState({ commanders: { ivora: 1 }, format: 'commander' }), { type: 'deck', id: 'deck_commandercommand' });
	assert.equal(detail.format, 'commander');
	assert.deepEqual(detail.commanders?.map((card) => [card.name, card.count, card.board]), [['Ivora, Insatiable Heir', 1, 'commander']]);
	assert.deepEqual(detail.cards.map((card) => card.board), ['main', 'main']);
	assert.equal(detail.artwork !== undefined, true);
});

test('a deck saved before formats and commanders existed reads as Constructed with no commanders', () => {
	const detail = project<DeckDetail>(deckState({}), { type: 'deck', id: 'deck_commandercommand' });
	assert.equal(formatOf(detail), 'constructed');
	assert.deepEqual(detail.commanders, []);
	assert.deepEqual(boardsForDeck(detail), ['main', 'side']);
});

test('a Commander deck lists its commander board first and counts the commanders among its cards', () => {
	const detail = project<DeckDetail>(deckState({ commanders: { ivora: 1 }, format: 'commander' }), { type: 'deck', id: 'deck_commandercommand' });
	const grouped = groupDeck(detail);
	assert.deepEqual(boardsForDeck(grouped), ['commander', 'main', 'side']);
	assert.equal(grouped.boards.commander.count, 1);
	assert.equal(deckCardCount(grouped), 22);
	assert.deepEqual(boardsForFormat('brawl'), ['commander', 'main', 'side']);
	// A Commander deck shows the companion board only when it holds one.
	assert.deepEqual(boardsForDeck({ format: 'commander', commanders: [{}], companions: [{}] }), ['commander', 'main', 'companion', 'side']);
	// A Constructed deck shows the companion board only when it holds one.
	assert.deepEqual(boardsForDeck({ format: 'constructed', companions: [{}] }), ['main', 'companion', 'side']);
	assert.deepEqual(boardsForFormat('constructed'), ['main', 'side']);
	assert.deepEqual(boardsForFormat(undefined), ['main', 'side']);
});

test('the deck list shows the colors of the commanders with the main deck', () => {
	const summaries = project<Array<{ colors: string[] }>>(deckState({ commanders: { ivora: 1 }, format: 'commander' }), { type: 'decks' });
	assert.deepEqual(summaries[0].colors, ['U', 'R']);
});

test('card steps move copies into the commander board and write them as commander edits', () => {
	const before = printingCounts([{ uuid: 'ivora', count: 1, board: 'main' }]);
	const after = applySteps(before, [{ type: 'move', uuid: 'ivora', from: 'main', to: 'commander', count: 1 }]);
	assert.deepEqual(after.get('ivora'), { main: 0, side: 0, commander: 1, companion: 0 });
	assert.deepEqual(countEdits(before, after), [
		{ uuid: 'ivora', action: 'set', count: 0 },
		{ uuid: 'ivora', action: 'set', count: 1, board: 'commander' }
	]);
	// Moving without a target still swaps the main board and the sideboard.
	assert.deepEqual(applySteps(before, [{ type: 'move', uuid: 'ivora', from: 'main', count: 1 }]).get('ivora'), { main: 0, side: 1, commander: 0, companion: 0 });
});

test('only the side and commander boards name their board in an edit', () => {
	assert.deepEqual(boardOf('main'), {});
	assert.deepEqual(boardOf('side'), { board: 'side' });
	assert.deepEqual(boardOf('commander'), { board: 'commander' });
	assert.deepEqual(cardEdit('a', 'add', 1, 'main'), { uuid: 'a', action: 'add', count: 1 });
	assert.deepEqual(cardEdit('a', 'add', 1, 'commander'), { uuid: 'a', action: 'add', count: 1, board: 'commander' });
});

test('marking a sideboard copy as the companion moves it out of the sideboard, and unmarking returns it', () => {
	const before = new Map([['counter', { main: 0, side: 2, commander: 0, companion: 0 }]]);
	const marked = applySteps(before, [{ type: 'move', uuid: 'counter', from: 'side', to: 'companion', count: 1 }]);
	assert.deepEqual(marked.get('counter'), { main: 0, side: 1, commander: 0, companion: 1 });
	assert.deepEqual(countEdits(before, marked), [
		{ uuid: 'counter', action: 'set', count: 1, board: 'side' },
		{ uuid: 'counter', action: 'set', count: 1, board: 'companion' }
	]);
	const unmarked = applySteps(marked, [{ type: 'move', uuid: 'counter', from: 'companion', count: 1 }]);
	assert.deepEqual(unmarked.get('counter'), { main: 0, side: 2, commander: 0, companion: 0 });
});

test('a deck saved before companions existed reads with an empty companion board, and a stored companion reads on its own board', () => {
	const old = project<DeckDetail>(deckState({ commanders: { ivora: 1 }, format: 'commander' }), { type: 'deck', id: 'deck_commandercommand' });
	assert.deepEqual(old.companions, []);
	assert.deepEqual(groupDeck(old).boards.companion.count, 0);
	const held = project<DeckDetail>(deckState({ companions: { ivora: 1 }, format: 'commander' }), { type: 'deck', id: 'deck_commandercommand' });
	assert.deepEqual(held.companions?.map((card) => [card.name, card.count, card.board]), [['Ivora, Insatiable Heir', 1, 'companion']]);
});
