/** A model that failed four times in a row counts as switched off; after a minute a call tries it again. */
export function breaker() {
  let fails = 0;
  let until = 0;
  return {
    /** `up`: the model answered, whatever it said. */
    heard(up: boolean): void {
      if (up) fails = until = 0;
      // ponytail: calls already on their way count too, and several may try it again at once
      else if (++fails >= 4) until = Date.now() + 60_000;
    },
    open: (): boolean => Date.now() < until,
  };
}
