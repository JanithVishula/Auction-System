/** Small repeatable generator, so a failure can be reproduced from its seed. */
export function randomNumbers(seed: number) {
  let value = seed;
  return (max: number) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % max;
  };
}
