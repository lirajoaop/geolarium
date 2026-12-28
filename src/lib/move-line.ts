/**
 * Runs the moves of a round one at a time, in the order they were made, so a
 * quick player never waits to make the next one. When a move fails, those
 * already waiting behind it get the same result without being run.
 */
export function moveLine<Result>() {
  let tail: Promise<unknown> = Promise.resolve();
  let failures = 0;
  let failure: Result;
  return (move: () => Promise<Result>, isFailure: (result: Result) => boolean): Promise<Result> => {
    const before = failures;
    const turn = tail.then(async () => {
      if (failures !== before) return failure;
      const result = await move();
      if (isFailure(result)) {
        failures++;
        failure = result;
      }
      return result;
    });
    tail = turn.catch(() => {});
    return turn;
  };
}
