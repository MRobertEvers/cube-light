import React from 'react';
import { GroupedDeck } from '../../../domain/deck/grouping';
import { deckCardCount } from '../../../domain/deck/boards';

import styles from './deck-stats-summary.module.css';

interface DeckStatsSummaryProps {
	deck: GroupedDeck;
}
export function DeckStatsSummary(props: DeckStatsSummaryProps) {
	const { deck } = props;

	return (
		<div className={styles['deck-stats-summary-container']}>
			<span className={styles['item']}>
				<span className={styles['focus-item']}>{deckCardCount(deck)} </span>
				{deckCardCount(deck) === 1 ? 'card' : 'cards'}
			</span>
			{deck.boards.side.count > 0 && (
				<span className={styles['item']}>
					<span className={styles['focus-item']}>
						{deck.boards.side.count}{' '}
					</span>
					in sideboard
				</span>
			)}
		</div>
	);
}
