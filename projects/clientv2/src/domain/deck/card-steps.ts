import type { CardEdit, DeckBoard } from '@torimtg/core';
import { otherBoard } from './boards';

export const MAX_COPIES = 999;

/** Copies of one printing in each board. */
export type BoardCounts = Record<DeckBoard, number>;

export const NO_COPIES: BoardCounts = { main: 0, side: 0, commander: 0, companion: 0 };

/** Every board, main first, which is the order edits are written in. */
const EDIT_BOARDS: readonly DeckBoard[] = ['main', 'side', 'commander', 'companion'];

/** Every printing's copies in each board, by UUID. */
export type PrintingCounts = ReadonlyMap<string, BoardCounts>;

/**
 * One change the card editor makes, stated as what the user did, not the count it
 * leads to. Steps apply to whatever the deck holds when they are saved, so a
 * step taken before an earlier one has saved still counts.
 */
export type DeckCardStep =
	/** Adds (positive) or removes (negative) copies of a printing in one board. */
	| { type: 'adjust'; uuid: string; board: DeckBoard; delta: number }
	/** Moves up to `count` copies of a printing out of `from` into `to`, or the other board when `to` is not given. */
	| { type: 'move'; uuid: string; from: DeckBoard; to?: DeckBoard; count: number }
	/** Moves every copy of `from`, in both boards, to the printing `to`. */
	| { type: 'replace'; from: string; to: string };

export function countsIn(counts: PrintingCounts, uuid: string): BoardCounts {
	return counts.get(uuid) ?? NO_COPIES;
}

/** Totals each printing's copies per board from deck card rows. */
export function printingCounts(
	cards: readonly { uuid: string; count: number; board?: DeckBoard }[]
): Map<string, BoardCounts> {
	const byUuid = new Map<string, BoardCounts>();
	for (const card of cards) {
		const existing = countsIn(byUuid, card.uuid);
		const counts: BoardCounts = { ...existing };
		counts[card.board ?? 'main'] += card.count;
		byUuid.set(card.uuid, counts);
	}
	return byUuid;
}

function clamp(count: number) {
	return Math.max(0, Math.min(MAX_COPIES, count));
}

/** `counts` after `step`. A step the deck no longer allows does as much as it can. */
export function applyStep(
	counts: PrintingCounts,
	step: DeckCardStep
): Map<string, BoardCounts> {
	const next = new Map(counts);
	switch (step.type) {
		case 'adjust': {
			const current = countsIn(counts, step.uuid);
			const adjusted: BoardCounts = { ...current };
			adjusted[step.board] = clamp(current[step.board] + step.delta);
			next.set(step.uuid, adjusted);
			return next;
		}
		case 'move': {
			const current = countsIn(counts, step.uuid);
			const to = step.to ?? otherBoard(step.from);
			const moved = Math.max(
				0,
				Math.min(step.count, current[step.from], MAX_COPIES - current[to])
			);
			const movedCounts: BoardCounts = { ...current };
			movedCounts[step.from] = current[step.from] - moved;
			movedCounts[to] = current[to] + moved;
			next.set(step.uuid, movedCounts);
			return next;
		}
		case 'replace': {
			const source = countsIn(counts, step.from);
			const destination = countsIn(counts, step.to);
			if (step.from === step.to) return next;
			next.set(step.from, { ...NO_COPIES });
			next.set(step.to, {
				main: clamp(destination.main + source.main),
				side: clamp(destination.side + source.side),
				commander: clamp(destination.commander + source.commander),
				companion: clamp(destination.companion + source.companion)
			});
			return next;
		}
	}
}

export function applySteps(
	counts: PrintingCounts,
	steps: readonly DeckCardStep[]
): Map<string, BoardCounts> {
	return steps.reduce(applyStep, new Map(counts));
}

/**
 * The exact counts that turn `before` into `after`, one per printing and board that
 * changed. The main board is left implicit, matching edits saved before boards existed.
 */
export function countEdits(
	before: PrintingCounts,
	after: PrintingCounts
): CardEdit[] {
	return Array.from(
		new Set(Array.from(before.keys()).concat(Array.from(after.keys())))
	).flatMap((uuid) =>
		EDIT_BOARDS.filter(
			(board) => countsIn(before, uuid)[board] !== countsIn(after, uuid)[board]
		).map((board): CardEdit =>
			board === 'main'
				? { uuid, action: 'set', count: countsIn(after, uuid)[board] }
				: {
						uuid,
						action: 'set',
						count: countsIn(after, uuid)[board],
						board
					}
		)
	);
}
