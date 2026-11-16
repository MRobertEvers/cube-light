import React, { useEffect, useId, useRef, useState } from 'react';
import { Spinner } from '../../../../kit/components/Spinner/Spinner';
import { EnterIcon } from '../../../../kit/components/Icons/EnterIcon';
import { AlertIcon } from '../../../../kit/components/Icons/AlertIcon';
import { Button } from 'src/ui/kit/components/Button/Button';
import { HeaderBackButton } from 'src/ui/kit/components/BackLink/BackLink';
import { HeaderBackSlot } from 'src/ui/kit/components/Header/HeaderBackSlot';
import { Counter } from 'src/ui/kit/components/Counter/Counter';
import { SuggestionInput } from 'src/ui/kit/components/SuggestionInput/SuggestionInput';
import { useAsyncReducer } from 'src/ui/kit/hooks/useAsyncReducer';
import { Actions, initialState, reducerAddCard } from './add-card-state';
import { addCardByName } from 'src/redux/decks/decks.thunks';
import { searchCardNames } from 'src/redux/card-name-lookup/card-name-lookup.thunks';
import { useAppDispatch } from 'src/redux/use-app-dispatch';
import styles from './card-adder.module.css';
import { boardsForFormat } from 'src/domain/deck/boards';
import { useAppSelector } from 'src/redux/use-app-selector';
import { selectDeck } from 'src/redux/decks/decks.selectors';
import { ownedSummary, useCardSource, type CardSource } from './use-card-source';
import { CardSourceSwitch, NoOwnedMatch, OwnedNote } from './CardSourceSwitch';

const QUANTITY_LABELS = {
	main: 'Main deck',
	side: 'Sideboard',
	commander: 'Commander',
	companion: 'Companion'
} as const;

export enum AddCardEventType {
	SUBMIT = 'AddCardEvent/SUBMIT',
	CLOSE = 'AddCardEvent/CLOSE'
}

export type AddCardEvent = {
	type: AddCardEventType;
};

export interface AddCardProps {
	deckId: string;
	onEvent: (e: AddCardEvent) => void;
}

export function AddCard(props: AddCardProps) {
	const { deckId, onEvent } = props;
	const storeDispatch = useAppDispatch();
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isSearching, setIsSearching] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [state, dispatch] = useAsyncReducer(reducerAddCard, initialState);
	const cardSource = useCardSource(deckId);
	const {
		suggestionsData: suggestions,
		viewIsDropDownVisible,
		viewAddItemText,
		viewAddItemCounts
	} = state;
	const deckFormat = useAppSelector((root) => selectDeck(root, deckId))?.format;
	const boards = boardsForFormat(deckFormat);
	const totalCount =
		viewAddItemCounts.main +
		viewAddItemCounts.side +
		viewAddItemCounts.commander +
		viewAddItemCounts.companion;
	const dialogRef = useRef<HTMLFormElement>(null);
	const addItemInputRef = useRef<HTMLInputElement>(null);
	const focusSubmitAfterSelect = useRef(false);
	const requestIdRef = useRef(0);
	const queryRef = useRef('');
	const warmedSuggestions = useRef(false);
	const hintId = useId();
	const errorId = useId();
	useEffect(() => {
		const previousFocus = document.activeElement as HTMLElement | null;
		addItemInputRef.current?.focus();
		return function () {
			return previousFocus?.focus();
		};
	}, []);

	/** Shows the names matching `query`, unless the user has typed on since asking. */
	function search(query: string, requestId: number, sourceArg?: CardSource) {
		const source = sourceArg === undefined ? cardSource.source : sourceArg;
		function show(sorted: string[], failed: boolean) {
			if (requestId !== requestIdRef.current || query !== queryRef.current)
				return;
			dispatch(
				Actions.setSuggestionsData({
					sorted,
					set: new Set(sorted.map((name) => name.toLowerCase()))
				})
			);
			setIsSearching(false);
			if (failed) setError('Unable to search cards. Please try again.');
			dispatch(
				Actions.setViewIsDropDownVisible(
					sorted.length > 0 &&
						document.activeElement === addItemInputRef.current
				)
			);
		}
		// The collection is searched here and now; every card goes through the name index.
		if (source === 'collection') {
			show(query.trim() ? cardSource.suggest(query) : [], false);
			return;
		}
		storeDispatch(searchCardNames(query))
			.unwrap()
			.then(
				(sorted) => show(sorted, false),
				() => show([], true)
			);
	}

	/** Searches the other source for what is typed so far. */
	function switchSource(source: CardSource) {
		cardSource.setSource(source);
		setError(null);
		requestIdRef.current += 1;
		if (!viewAddItemText.trim()) return;
		queryRef.current = viewAddItemText;
		setIsSearching(true);
		search(viewAddItemText, requestIdRef.current, source);
		addItemInputRef.current?.focus();
	}

	useEffect(() => {
		if (warmedSuggestions.current) return;
		warmedSuggestions.current = true;
		// Loads the name index before the first keystroke, in case the search moves to every card.
		search('', -1, 'all');
	}, []);
	const exactMatch = suggestions.sorted.find(
		(suggestion) =>
			suggestion.toLowerCase() === viewAddItemText.trim().toLowerCase()
	);
	const resolvedCardName =
		!isSearching && (exactMatch || suggestions.sorted.length === 1)
			? (exactMatch ?? suggestions.sorted[0])
			: null;
	const canSubmit =
		Boolean(resolvedCardName) && totalCount > 0 && !isSubmitting;
	const owned = resolvedCardName ? cardSource.describe(resolvedCardName) : null;
	const noOwnedMatch =
		cardSource.source === 'collection' &&
		!cardSource.loading &&
		!isSearching &&
		viewAddItemText.trim() !== '' &&
		suggestions.sorted.length === 0;

	// Tab-choosing a card jumps straight to the submit button once it re-renders enabled.
	useEffect(() => {
		if (!focusSubmitAfterSelect.current) return;
		focusSubmitAfterSelect.current = false;
		const submit = dialogRef.current?.querySelector<HTMLButtonElement>(
			'button[type="submit"]'
		);
		if (submit && !submit.disabled) submit.focus();
	});

	function selectSuggestion(suggestion: string, keepFocusArg?: boolean) {
		const keepFocus = keepFocusArg === undefined ? true : keepFocusArg;

		requestIdRef.current += 1;
		queryRef.current = suggestion;
		dispatch(Actions.setViewAddItemText(suggestion));
		dispatch(
			Actions.setSuggestionsData({
				sorted: [suggestion],
				set: new Set([suggestion.toLowerCase()])
			})
		);
		dispatch(Actions.setViewIsDropDownVisible(false));
		setIsSearching(false);
		setError(null);
		if (keepFocus) addItemInputRef.current?.focus();
		else focusSubmitAfterSelect.current = true;
	}

	function submitCard() {
		if (!resolvedCardName || isSubmitting) {
			addItemInputRef.current?.focus();
			return;
		}
		if (totalCount === 0) return;
		setIsSubmitting(true);
		setError(null);
		dispatch(Actions.setViewIsDropDownVisible(false));
		storeDispatch(
			addCardByName({
				deckId,
				cardName: resolvedCardName,
				counts: viewAddItemCounts,
				printing: cardSource.printingFor(resolvedCardName)
			})
		)
			.unwrap()
			.then(
				() => onEvent({ type: AddCardEventType.SUBMIT }),
				() => {
					setIsSubmitting(false);
					setError('Unable to add this card. Please try again.');
				}
			);
	}

	return (
		<form
			ref={dialogRef}
			className={styles['dialog']}
			role="dialog"
			aria-modal="true"
			aria-busy={isSubmitting}
			aria-labelledby="add-card-title"
			onSubmit={(event) => {
				event.preventDefault();
				submitCard();
			}}
			onKeyDown={(event) => {
				if (event.key === 'Escape' && !isSubmitting) {
					event.preventDefault();
					onEvent({ type: AddCardEventType.CLOSE });
				}
				if (event.key !== 'Tab' || event.defaultPrevented) return;
				const focusable = Array.from(
					dialogRef.current?.querySelectorAll<HTMLElement>(
						'input:not(:disabled), button:not(:disabled)'
					) ?? []
				);
				if (event.shiftKey && document.activeElement === focusable[0]) {
					event.preventDefault();
					focusable[focusable.length - 1]?.focus();
				} else if (
					!event.shiftKey &&
					document.activeElement === focusable[focusable.length - 1]
				) {
					event.preventDefault();
					focusable[0]?.focus();
				}
			}}
		>
			<header className={styles['top-bar']}>
				<HeaderBackSlot>
					{/* Phones fill the screen and close from the top bar, so Cancel hides. */}
					<HeaderBackButton
						inline
						label="Close add a card"
						onClick={() => {
							if (!isSubmitting)
								onEvent({ type: AddCardEventType.CLOSE });
						}}
					/>
				</HeaderBackSlot>
				<h2 id="add-card-title">Add a card</h2>
			</header>
			<div className={styles['body']}>
				<p className={styles['intro']}>
					Search for a card, then choose how many to add.
				</p>
				<CardSourceSwitch
					source={cardSource.source}
					onChange={switchSource}
					disabled={isSubmitting}
				/>
				<div className={styles['field']}>
					<label htmlFor="add-card-search">Card</label>
					<SuggestionInput
						id="add-card-search"
						inputRef={addItemInputRef}
						value={viewAddItemText}
						suggestions={suggestions.sorted}
						open={viewIsDropDownVisible}
						onOpenChange={(open) =>
							dispatch(Actions.setViewIsDropDownVisible(open))
						}
						onChange={(query) => {
							queryRef.current = query;
							requestIdRef.current += 1;
							dispatch(Actions.setViewAddItemText(query));
							setError(null);
							if (!query.trim()) {
								setIsSearching(false);
								dispatch(
									Actions.setSuggestionsData({
										sorted: [],
										set: new Set()
									})
								);
								dispatch(
									Actions.setViewIsDropDownVisible(false)
								);
								return;
							}
							setIsSearching(true);
							dispatch(
								Actions.setViewIsDropDownVisible(
									suggestions.sorted.length > 0
								)
							);
							search(query, requestIdRef.current);
						}}
						onSelect={selectSuggestion}
						enterSelects={
							suggestions.sorted.length === 1 && !exactMatch
								? suggestions.sorted[0]
								: undefined
						}
						tabSelects={
							suggestions.sorted.length === 1
								? suggestions.sorted[0]
								: undefined
						}
						tabBrowses
						placeholder={
							cardSource.source === 'collection'
								? 'Search your collection'
								: 'Start typing a card name'
						}
						indicator={
							isSearching ? (
								<Spinner />
							) : viewAddItemText ? (
								resolvedCardName ? (
									<EnterIcon />
								) : (
									<AlertIcon />
								)
							) : null
						}
						listLabel="Card suggestions"
						aria-describedby={`${hintId}${error ? ` ${errorId}` : ''}`}
						aria-invalid={Boolean(error)}
					/>
					<OwnedNote
						summary={owned ? ownedSummary(owned, cardSource.deckNames) : null}
						short={!!owned && owned.free < totalCount}
					/>
					{noOwnedMatch && (
						<NoOwnedMatch
							query={viewAddItemText}
							onSearchAll={() => switchSource('all')}
						/>
					)}
					<p id={hintId} className={styles['field-hint']}>
						{cardSource.source === 'collection' && cardSource.loading
							? 'Reading your collection…'
							: isSearching
							? 'Searching cards…'
							: viewAddItemText && !resolvedCardName
								? 'Choose a suggestion or enter an exact card name.'
								: 'Use Tab or arrow keys to browse suggestions; press Enter to choose.'}
					</p>
					{error && (
						<p
							id={errorId}
							className={styles['error']}
							role="alert"
						>
							{error}
						</p>
					)}
				</div>
				<div className={styles['quantities']}>
					{boards.map((board) => (
						<div key={board} className={styles['quantity-row']}>
							<div>
								<span className={styles['quantity-title']}>
									{QUANTITY_LABELS[board]}
								</span>
								<span className={styles['quantity-subtitle']}>
									Number of copies
								</span>
							</div>
							<Counter
								count={viewAddItemCounts[board]}
								min={0}
								label={`${QUANTITY_LABELS[board]} copies`}
								setCount={(count) =>
									dispatch(
										Actions.setViewAddItemCount({
											board,
											count
										})
									)
								}
							/>
						</div>
					))}
				</div>
			</div>
			<div className={styles['modal-buttons']}>
				<Button
					className={styles['cancel-button']}
					disabled={isSubmitting}
					onClick={() => onEvent({ type: AddCardEventType.CLOSE })}
				>
					Cancel
				</Button>
				<Button
					className={styles['add-button']}
					type="submit"
					disabled={!canSubmit}
				>
					{isSubmitting ? (
						<>
							<Spinner /> Adding…
						</>
					) : (
						'Add card'
					)}
				</Button>
			</div>
		</form>
	);
}
