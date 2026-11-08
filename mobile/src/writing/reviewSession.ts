/**
 * In-memory hand-off between the composer and the entry screen
 * (WRITING_JOURNAL_V1 TASK-WJ-015 / TASK-WJ-016).
 *
 * The learner confirms the review on the composer, which persists the draft,
 * marks it submitted and navigates to the entry screen. A route param is not
 * used (the entry route carries only its id), so the confirmation is passed
 * through this tiny process-local registry; the entry screen consumes it once
 * and starts the runner.
 *
 * `activeRuns` prevents two runners for the same entry in one app session:
 * re-opening an entry while its review is already running never starts a
 * second job. Nothing here is persisted; a cold start reconstructs the state
 * from the entry's status (`reviewing` / `failed` resume, `submitted` asks).
 */

const pendingReviewRequests = new Set<number>();
const activeRuns = new Set<number>();

/** Record that the learner confirmed a review for `entryId`. */
export function requestWritingReview(entryId: number): void {
  pendingReviewRequests.add(entryId);
}

/** Consume the confirmation, if one is pending for `entryId`. */
export function consumeWritingReviewRequest(entryId: number): boolean {
  return pendingReviewRequests.delete(entryId);
}

/** Whether a review run is currently active for `entryId`. */
export function isWritingReviewActive(entryId: number): boolean {
  return activeRuns.has(entryId);
}

/** Claim the single run slot for `entryId`; false when one is already active. */
export function beginWritingReview(entryId: number): boolean {
  if (activeRuns.has(entryId)) {
    return false;
  }
  activeRuns.add(entryId);
  return true;
}

/** Release the run slot once the runner settles or aborts. */
export function endWritingReview(entryId: number): void {
  activeRuns.delete(entryId);
}

/** Test helper: forget every in-flight confirmation and run. */
export function resetWritingReviewSession(): void {
  pendingReviewRequests.clear();
  activeRuns.clear();
}
