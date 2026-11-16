import React, { useEffect, useState } from 'react';
import { BackLink } from '../../kit/components/BackLink/BackLink';
import { Button } from '../../kit/components/Button/Button';
import { NextPage } from '../../kit/components/Page/NextPage';
import { Page } from '../../kit/components/Page/Page';
import { useSavedData } from '../../kit/hooks/useSavedData';
import { useAppDispatch } from '../../../redux/use-app-dispatch';
import { useAppSelector } from '../../../redux/use-app-selector';
import { selectSession } from '../../../redux/session/session.selectors';
import {
	checkDeckForPlay,
	readPlayPrepared,
	startDeckGame,
	stopDeckGame,
	watchGameOver
} from '../../../redux/play/play.thunks';
import { DECK_FORMAT_LABELS } from '../../../domain/deck/boards';
import {
	deckPlayBadge,
	isMultiplayerFormat,
	seatCounts,
	type TorimtgDeckCheck
} from '../../../domain/torimtg/torimtg-play';
import { DeckPlayBadge } from './DeckPlayBadge';
import styles from './play.module.css';

export type PlayPageProps = { deckId: string };

type CheckState =
	| { status: 'checking' }
	| { status: 'unavailable' }
	| { status: 'done'; check: TorimtgDeckCheck };

/**
 * Plays a deck in the ToriMTG game (torimtg/DESIGN.md §7.2): the game checks the deck first, a
 * Commander or Brawl deck names how many seats the table has, and the game opens full screen
 * over the page. Leaving the page or the game ends it.
 */
export function PlayPage(props: PlayPageProps) {
	const { deckId } = props;
	const dispatch = useAppDispatch();
	const session = useAppSelector(selectSession);
	const prepared = useSavedData(`play:${deckId}`, () => readPlayPrepared(deckId));
	const [checkState, setCheckState] = useState<CheckState>({ status: 'checking' });
	const [players, setPlayers] = useState(2);
	const [playing, setPlaying] = useState(false);
	const [startError, setStartError] = useState<string | null>(null);
	const [result, setResult] = useState<string | null>(null);
	const game = prepared.value?.game;
	const available = prepared.value?.available ?? false;
	const decklist = game?.decklist;

	// The game checks the deck once it is known, and again when the list changes.
	useEffect(() => {
		if (!decklist || !available) return;
		let active = true;
		setCheckState({ status: 'checking' });
		dispatch(checkDeckForPlay(deckId)).then(
			(check) => {
				if (active) setCheckState(check ? { status: 'done', check } : { status: 'unavailable' });
			},
			() => {
				if (active) setCheckState({ status: 'unavailable' });
			}
		);
		return function () {
			active = false;
		};
	}, [dispatch, deckId, decklist, available]);

	useEffect(() => {
		const stopWatching = dispatch(
			watchGameOver((json) => {
				setResult(json);
			})
		);
		return function () {
			stopWatching();
			dispatch(stopDeckGame());
		};
	}, [dispatch]);

	async function play() {
		setStartError(null);
		setResult(null);
		const name = session.status === 'signed-in' ? session.user.username : '';
		const started = await dispatch(startDeckGame(deckId, players, name)).catch(() => false);
		if (started) setPlaying(true);
		else setStartError('The game would not start this deck. Check it for problems and try again.');
	}

	function leave() {
		dispatch(stopDeckGame());
		setPlaying(false);
	}

	const seats = seatCounts(game?.format);
	const badge = checkState.status === 'done' ? deckPlayBadge(checkState.check) : null;
	const ready = checkState.status === 'done' && !!badge?.ready;

	return (
		<NextPage title="Play">
			<Page>
				<main className={styles['page']}>
					<BackLink to={`/deck/${deckId}`}>Back to deck</BackLink>
					<h1>{game ? `Play ${game.name}` : 'Play'}</h1>
					{prepared.failed && !game ? (
						<p role="alert">Unable to load this deck.</p>
					) : !game ? (
						<p>Loading deck…</p>
					) : !available ? (
						<p role="alert">
							{typeof navigator !== 'undefined' && navigator.onLine === false
								? 'You are offline, and the ToriMTG game has not been loaded on this device yet. Open this page once while online.'
								: 'The ToriMTG game is not installed on this server.'}
						</p>
					) : (
						<section className={styles['setup']} aria-label="Game setup">
							<p className={styles['format']}>{DECK_FORMAT_LABELS[game.format]}</p>
							{checkState.status === 'checking' && (
								<p role="status">Checking the deck with the game…</p>
							)}
							{checkState.status === 'unavailable' && (
								<p role="alert">The game could not be loaded to check the deck.</p>
							)}
							{badge && <DeckPlayBadge badge={badge} />}
							{isMultiplayerFormat(game.format) && (
								<div className={styles['seats']}>
									<label htmlFor="play-seats">Players</label>
									<select
										id="play-seats"
										value={players}
										disabled={playing}
										onChange={(event) => setPlayers(Number(event.target.value))}
									>
										{seats.map((count) => (
											<option key={count} value={count}>
												{count === 2 ? '2 players' : `${count} players`}
											</option>
										))}
									</select>
									<p className={styles['hint']}>
										Every opponent seat is played by the game’s built-in
										computer player.
									</p>
								</div>
							)}
							<Button variant="primary" onClick={() => void play()} disabled={!ready || playing}>
								Play
							</Button>
							{startError && <p role="alert">{startError}</p>}
							{result && (
								<p role="status" className={styles['result']}>
									The game is over.
								</p>
							)}
						</section>
					)}
				</main>
				{playing && (
					<div className={styles['leave']}>
						<Button onClick={leave}>Leave game</Button>
					</div>
				)}
			</Page>
		</NextPage>
	);
}
