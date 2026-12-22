import type { GhostSample } from './GhostReplay';

const SAMPLE_KEYS = ['t', 'x', 'y', 'z', 'qx', 'qy', 'qz', 'qw'] as const;

/** Guards replays read from storage or the network, where any field can be broken. */
export const isGhostSample = (sample: unknown): sample is GhostSample =>
    typeof sample === 'object' &&
    sample !== null &&
    SAMPLE_KEYS.every((key) =>
        Number.isFinite((sample as Record<string, unknown>)[key])
    );
