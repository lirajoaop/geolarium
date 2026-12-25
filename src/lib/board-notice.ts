import type { ApiFailure } from "./daily-api";

/**
 * What a board says about its latest answer, under the notice of the page's
 * list of groups. An answer that failed like the list did is `covered` by that
 * notice, and stays so after the list is read, until the board is answered again.
 */
export function boardNotice<A extends { failure?: ApiFailure }>(answer: A | null, listFailure: ApiFailure | undefined, covered: A | null) {
  const alike = answer?.failure !== undefined && answer.failure === listFailure;
  const next = alike ? answer : covered;
  return { covered: next, failure: answer === next ? undefined : answer?.failure };
}
