import type { DeckFormat } from '../models/deck';

/**
 * What the app and the torimtg game say to each other (torimtg/DESIGN.md §7.2): the
 * decklist and options the app starts a game with, and the JSON torimtg's deck checks answer.
 */

/** A line the decklist reader could not use: `kind` is torimtg's diagnostic name. */
export type TorimtgProblem = { line: number; kind: string; name: string };

/** A rule of the format the deck breaks: torimtg's `code`, the card it is about, and the deck builder's words. */
export type TorimtgIssue = { code: string; card: string; text: string };

/**
 * What `torimtg_deck_check` answers, and with a Commander or Brawl format
 * `torimtg_deck_check_format` too, which adds `format`, `commanders` and `issues`.
 */
export type TorimtgDeckCheck = {
	ok: boolean;
	main: number;
	side: number;
	problems: TorimtgProblem[];
	format?: 'commander' | 'brawl';
	commanders?: string[];
	issues?: TorimtgIssue[];
};

/** The options `torimtg_host_start` takes. Constructed games pass none. */
export type TorimtgPlayOptions = { format: 'commander' | 'brawl'; players: number };

/** A game to start: the decklist, the player's name and the options. */
export type TorimtgGameRequest = {
	decklist: string;
	playerName: string;
	options: TorimtgPlayOptions | null;
};

/** Commander and Brawl tables take two to four seats (plan §14); every opponent is a heuristic seat. */
export const MIN_SEATS = 2;
export const MAX_SEATS = 4;

/** Whether the format is played at a table of two to four (Commander and Brawl). */
export function isMultiplayerFormat(
	format: DeckFormat | undefined
): format is 'commander' | 'brawl' {
	return format === 'commander' || format === 'brawl';
}

/** The seat counts a deck of this format can sit down at. */
export function seatCounts(format: DeckFormat | undefined): number[] {
	return isMultiplayerFormat(format) ? [2, 3, 4] : [2];
}

/** The options for a game of `format` with `players` seats, clamped to what the format allows; null for Constructed. */
export function playOptions(
	format: DeckFormat | undefined,
	players: number
): TorimtgPlayOptions | null {
	if (!isMultiplayerFormat(format)) return null;
	const seats = Number.isFinite(players) ? Math.round(players) : MIN_SEATS;
	return {
		format,
		players: Math.max(MIN_SEATS, Math.min(MAX_SEATS, seats))
	};
}

const PROBLEM_TEXT: Record<string, (name: string, format?: DeckFormat) => string> = {
	UNKNOWN: (name) => `${name} is not playable yet`,
	MALFORMED: (name) => `Could not read “${name}”`,
	OVER_DECK_CAP: (name) => `${name}: too many cards for one deck`,
	OVER_SIDEBOARD_CAP: (name) => `${name}: too many cards for the sideboard`,
	// The deck builder's words (torimtg meta_text.h, plan section 8.3).
	TOO_MANY_COMMANDERS: () => 'Too many commanders',
	COMMANDER_SIDEBOARD: (_name, format) =>
		format === 'brawl'
			? 'Brawl decks cannot contain a sideboard.'
			: 'Commander decks cannot contain a sideboard.'
};

/** One line of the decklist torimtg could not use, in words. */
export function problemText(problem: TorimtgProblem, format?: DeckFormat): string {
	const text = PROBLEM_TEXT[problem.kind];
	return text ? text(problem.name, format) : `${problem.name}: ${problem.kind}`;
}

/** How a deck stands for play, as the badge on it shows. */
export type DeckPlayBadge = {
	/** True when torimtg can play the deck as it is. */
	ready: boolean;
	label: string;
	/** Why not: the format's rules (torimtg's own wording) first, then the cards it cannot play yet. */
	reasons: string[];
};

/**
 * The badge for a check: "Ready to play", or "Not playable" with each reason. A Commander or
 * Brawl check lists its `issues` texts exactly as torimtg words them; a plain check lists the
 * lines the engine cannot play.
 */
export function deckPlayBadge(check: TorimtgDeckCheck): DeckPlayBadge {
	const reasons = (check.issues ?? [])
		.map((issue) => issue.text)
		.concat(check.problems.map((problem) => problemText(problem, check.format)));
	const unique = Array.from(new Set(reasons));
	return unique.length === 0 && check.ok
		? { ready: true, label: 'Ready to play', reasons: [] }
		: {
				ready: false,
				label: unique.length === 1 ? '1 problem' : `${unique.length} problems`,
				reasons: unique
			};
}
