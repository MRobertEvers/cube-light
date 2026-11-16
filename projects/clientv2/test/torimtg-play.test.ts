import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	deckPlayBadge,
	isMultiplayerFormat,
	playOptions,
	problemText,
	seatCounts,
	type TorimtgDeckCheck
} from '../src/domain/torimtg/torimtg-play';
import { deckGameOf, PlayApi } from '../src/engine/api/play';
import type { TorimtgHost } from '../src/engine/ports';
import type { DeckDetail, DeckCardEntry, DeckBoard } from '../src/domain/models/deck';

function entry(name: string, count: number, board: DeckBoard): DeckCardEntry {
	return { name, count, setCode: '', board, uuid: name, types: '', manaCost: '', image: '', art: '' } as DeckCardEntry;
}

function deck(extra: Partial<DeckDetail>): DeckDetail {
	return { name: 'Ivora', cards: [entry('Island', 20, 'main')], ...extra } as DeckDetail;
}

test('Commander and Brawl games take two to four seats, and Constructed none', () => {
	assert.deepEqual(playOptions('commander', 4), { format: 'commander', players: 4 });
	assert.deepEqual(playOptions('brawl', 3), { format: 'brawl', players: 3 });
	assert.deepEqual(playOptions('commander', 9), { format: 'commander', players: 4 });
	assert.deepEqual(playOptions('brawl', 1), { format: 'brawl', players: 2 });
	assert.deepEqual(playOptions('commander', Number.NaN), { format: 'commander', players: 2 });
	assert.equal(playOptions('constructed', 4), null);
	assert.equal(playOptions(undefined, 2), null);
	assert.deepEqual(seatCounts('commander'), [2, 3, 4]);
	assert.deepEqual(seatCounts('constructed'), [2]);
	assert.equal(isMultiplayerFormat('brawl'), true);
	assert.equal(isMultiplayerFormat('constructed'), false);
});

// The answers of torimtg's host_web.c: deck_check_json, with the texts of meta_text.h (TMG_META_TEXT_*).
const COMMANDER_CHECK: TorimtgDeckCheck = {
	ok: false,
	main: 59,
	side: 0,
	format: 'commander',
	commanders: ['Ivora, Insatiable Heir'],
	problems: [{ line: 7, kind: 'UNKNOWN', name: 'Nonexistent Wombat' }],
	issues: [
		{ code: 'BELOW_MIN', card: '', text: 'Commander decks must contain exactly 100 cards.' },
		{ code: 'COLOR_IDENTITY', card: 'Lightning Helix', text: "Lightning Helix is outside your commander's color identity" }
	]
};

test('a Commander check badges the deck with the issues in the game’s own words, then the cards it cannot play', () => {
	const badge = deckPlayBadge(COMMANDER_CHECK);
	assert.equal(badge.ready, false);
	assert.equal(badge.label, '3 problems');
	assert.deepEqual(badge.reasons, [
		'Commander decks must contain exactly 100 cards.',
		"Lightning Helix is outside your commander's color identity",
		'Nonexistent Wombat is not playable yet'
	]);
});

test('a check with nothing wrong is ready, and a plain check lists the cards it cannot play', () => {
	assert.deepEqual(deckPlayBadge({ ok: true, main: 60, side: 0, problems: [] }), { ready: true, label: 'Ready to play', reasons: [] });
	const plain = deckPlayBadge({ ok: false, main: 59, side: 0, problems: [{ line: 3, kind: 'UNKNOWN', name: 'Foo' }] });
	assert.deepEqual(plain, { ready: false, label: '1 problem', reasons: ['Foo is not playable yet'] });
	assert.equal(problemText({ line: 1, kind: 'COMMANDER_SIDEBOARD', name: 'x' }, 'commander'), 'Commander decks cannot contain a sideboard.');
	assert.equal(problemText({ line: 1, kind: 'COMMANDER_SIDEBOARD', name: 'x' }, 'brawl'), 'Brawl decks cannot contain a sideboard.');
	assert.equal(problemText({ line: 1, kind: 'TOO_MANY_COMMANDERS', name: 'x' }), 'Too many commanders');
	assert.equal(problemText({ line: 1, kind: 'NEW_KIND', name: 'x' }), 'x: NEW_KIND');
});

/** A host that records what it is asked and answers from a script. */
function scriptedHost(): TorimtgHost & { checks: Array<[string, string]>; starts: unknown[]; stops: number } {
	const host = {
		checks: [] as Array<[string, string]>,
		starts: [] as unknown[],
		stops: 0,
		available: async () => true,
		check: async (decklist: string, format: string) => {
			host.checks.push([decklist, format]);
			return COMMANDER_CHECK;
		},
		start: async (request: unknown) => {
			host.starts.push(request);
			return true;
		},
		stop: () => {
			host.stops += 1;
		},
		onGameOver: () => () => {}
	};
	return host as never;
}

test('a Commander deck is checked and started with its sections, its format and its seats', async () => {
	const host = scriptedHost();
	const commander = deck({
		format: 'commander',
		commanders: [entry('Ivora, Insatiable Heir', 1, 'commander')],
		cards: [entry('Island', 20, 'main')]
	});
	const play = new PlayApi({ get: async () => ({ value: commander, revision: 1 }) }, host);
	assert.equal(await play.check('deck_x'), COMMANDER_CHECK);
	assert.deepEqual(host.checks, [['Commander\n1 Ivora, Insatiable Heir\n\nDeck\n20 Island\n', 'commander']]);
	assert.equal(await play.start('deck_x', 3, 'Matthew'), true);
	assert.deepEqual(host.starts, [
		{ decklist: 'Commander\n1 Ivora, Insatiable Heir\n\nDeck\n20 Island\n', playerName: 'Matthew', options: { format: 'commander', players: 3 } }
	]);
	play.stop();
	assert.equal(host.stops, 1);
});

test('a Constructed deck starts a plain game with no options', async () => {
	const host = scriptedHost();
	const play = new PlayApi({ get: async () => ({ value: deck({ sideboard: [entry('Duress', 2, 'side')] }), revision: 1 }) }, host);
	await play.start('deck_x', 4, '');
	assert.deepEqual(host.starts, [{ decklist: '20 Island\n\nSideboard\n2 Duress\n', playerName: '', options: null }]);
	await play.check('deck_x');
	assert.equal(host.checks[0][1], 'constructed');
	assert.deepEqual(deckGameOf(deck({})).format, 'constructed');
});

test('an illegal sideboard card in a Commander deck still reaches the format check as a Sideboard, and a companion with Lessons keeps both piles', async () => {
	const host = scriptedHost();
	const illegal = deck({
		format: 'commander',
		commanders: [entry('Ivora, Insatiable Heir', 1, 'commander')],
		sideboard: [entry('Counterspell', 2, 'side')]
	});
	await new PlayApi({ get: async () => ({ value: illegal, revision: 1 }) }, host).check('deck_x');
	assert.deepEqual(host.checks, [['Commander\n1 Ivora, Insatiable Heir\n\nDeck\n20 Island\n\nSideboard\n2 Counterspell\n', 'commander']]);
	const lessons = deck({
		format: 'commander',
		commanders: [entry('Ivora, Insatiable Heir', 1, 'commander')],
		companions: [entry('Lurrus of the Dream-Den', 1, 'companion')],
		sideboard: [entry('Introduction to Prophecy', 2, 'side')]
	});
	await new PlayApi({ get: async () => ({ value: lessons, revision: 1 }) }, host).check('deck_x');
	assert.equal(host.checks[1][0], 'Commander\n1 Ivora, Insatiable Heir\n\nDeck\n20 Island\n\nCompanion\n1 Lurrus of the Dream-Den\n\nSideboard\n2 Introduction to Prophecy\n');
});

test('the sideboard problem torimtg reports against a commander deck reaches the badge in the deck builder’s words', () => {
	const badge = deckPlayBadge({ ok: false, main: 20, side: 2, problems: [{ line: 8, kind: 'COMMANDER_SIDEBOARD', name: 'Counterspell' }], format: 'commander', commanders: ['Ivora, Insatiable Heir'], issues: [] });
	assert.equal(badge.ready, false);
	assert.deepEqual(badge.reasons, ['Commander decks cannot contain a sideboard.']);
});
