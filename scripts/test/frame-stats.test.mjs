// the frame counters: a rolling 240-sample ring, a percentile that reads the
// newest first so old spikes age out, the gpu read back from timer queries
// when they're not disjoint, a pause that isn't a frame, and the bound call
// from what fills the frame
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

// the stats read performance.now(), so the clock is faked from here
let clock = 0;
performance.now = () => clock;

const { default: FrameStats } = await import(
    '../../src/Application/Utils/FrameStats.ts'
);

// a stand-in for the webgl2 context the timer queries ride on
const gl = () => {
    let next = 1;
    let disjoint = false;
    return {
        TIME_ELAPSED_EXT: 0x8e4d,
        GPU_DISJOINT_EXT: 0x8f95,
        QUERY_RESULT: 0x8866,
        QUERY_RESULT_AVAILABLE: 0x8867,
        getExtension: (name) =>
            name === 'EXT_disjoint_timer_query_webgl2'
                ? { TIME_ELAPSED_EXT: 0x8e4d, GPU_DISJOINT_EXT: 0x8f95 }
                : null,
        createQuery: () => ({ id: next++, ms: 0 }),
        deleteQuery: () => {},
        beginQuery: () => {},
        endQuery: () => {},
        getQueryParameter: (q, key) => {
            if (key === 0x8867) return true; // result available
            if (key === 0x8f95) return disjoint; // disjoint
            return q.ms || 0; // the elapsed ns
        },
        getParameter: (key) => (key === 0x8f95 ? disjoint : 0),
        setDisjoint: (v) => (disjoint = v),
    };
};

class FakeWebGL2 {
    static name = 'FakeWebGL2';
}

const ticks = (stats, n, ms) => {
    for (let i = 0; i < n; i++) {
        clock += ms;
        stats.beginTick();
        stats.endTick();
    }
};

test('a webgl2 context finds the timer extension, anything else does not', () => {
    globalThis.WebGL2RenderingContext = FakeWebGL2;
    const ctx = gl();
    Object.setPrototypeOf(ctx, FakeWebGL2.prototype);
    assert.equal(new FrameStats(ctx).hasGpuTimer, true);
    delete globalThis.WebGL2RenderingContext;
    assert.equal(new FrameStats({}).hasGpuTimer, false);
    assert.equal(new FrameStats(null).hasGpuTimer, false);
});

test('the percentiles read the newest frames and settle on the median', () => {
    const stats = new FrameStats(null);
    ticks(stats, 200, 16.7);
    const s = stats.summary();
    assert.equal(s.frames, 120);
    assert.ok(Math.abs(s.frameP50 - 16.7) < 0.5, `median ${s.frameP50}`);
    assert.ok(s.frameP95 >= s.frameP50 && s.frameP99 >= s.frameP95);
    assert.equal(s.gpuP50, null);
});

test('a debugger pause between ticks is not a frame: 2 s or more is dropped', () => {
    const stats = new FrameStats(null);
    ticks(stats, 30, 16.7);
    // the pause lands as the interval into the next tick
    clock += 5000;
    stats.beginTick();
    stats.endTick();
    const s = stats.summary();
    assert.equal(s.frames, 29);
    assert.ok(s.frameP50 < 20, `no pause counted (${s.frameP50})`);
});

test('the gpu time comes back from the query when it is not disjoint', async () => {
    globalThis.WebGL2RenderingContext = FakeWebGL2;
    const ctx = gl();
    Object.setPrototypeOf(ctx, FakeWebGL2.prototype);
    const { default: FrameStats2 } = await import(
        '../../src/Application/Utils/FrameStats.ts'
    );
    const stats = new FrameStats2(ctx);
    ticks(stats, 30, 16.7);
    // the last frame costs 10 ms on the gpu
    stats.beginGpu();
    stats.query.ms = 10 * 1e6;
    stats.endGpu();
    // the read-back lands on the same end: the query resolves straight away
    const s = stats.summary();
    delete globalThis.WebGL2RenderingContext;
    assert.ok(s.gpuP50 !== null, `gpu read back (${s.gpuP50})`);
    assert.ok(Math.abs(s.gpuP50 - 10) < 0.01, `10 ms reported (${s.gpuP50})`);
    // a disjoint timer's reading is thrown away
    ctx.setDisjoint(true);
    const thrown = new FrameStats2(ctx);
    thrown.beginGpu();
    thrown.endGpu();
    assert.equal(thrown.gpu.count, 0);
});

test('a scene switch drops everything measured so far', () => {
    const stats = new FrameStats(null);
    ticks(stats, 30, 16.7);
    stats.reset();
    const s = stats.summary();
    assert.deepEqual(
        [s.frames, s.frameP50, s.frameP95, s.cpuP50, s.bound],
        [0, 0, 0, 0, 'unknown']
    );
});
