import React from 'react';
import type { DeckPlayBadge as DeckPlayBadgeData } from '../../../domain/torimtg/torimtg-play';
import styles from './play.module.css';

/** Whether the game can play the deck, and if not, each reason in the game's own words. */
export function DeckPlayBadge(props: { badge: DeckPlayBadgeData }) {
	const { badge } = props;
	return (
		<div className={styles['badge']} data-ready={badge.ready || undefined}>
			<strong>{badge.label}</strong>
			{badge.reasons.length > 0 && (
				<ul>
					{badge.reasons.map((reason) => (
						<li key={reason}>{reason}</li>
					))}
				</ul>
			)}
		</div>
	);
}
