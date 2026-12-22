// Deterministic so tests never depend on chance.
let seed = 1;
const next = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
};
export const randomInt = (maxExclusive) => Math.floor(next() * maxExclusive);
export const randomRange = (min, max) => min + next() * (max - min);
