import type { ApiFailure } from "./daily-api";

/**
 * What a board says about its latest answer, under the notice of the page's
 * list of groups. An answer that failed like the list did is `covered` by that
 * notice. If the list is read first, it stays so while the board is read again.
 */
export function boardNotice<A extends { failure?: ApiFailure }>(
  answer: A | null,
  listFailure: ApiFailure | undefined,
  covered: A | null,
  rereading: boolean,
) {
  const alike = answer?.failure !== undefined && answer.failure === listFailure;
  const quiet = alike || (rereading && answer === covered);
  return { covered: quiet ? answer : null, failure: quiet ? undefined : answer?.failure };
}
