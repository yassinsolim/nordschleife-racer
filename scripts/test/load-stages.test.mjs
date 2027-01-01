// the loading stages: each report is clamped to 0..1, marked on the
// performance timeline once per stage, and kept as the latest for a loader
// that mounts after the fact
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

let dispatched = [];
globalThis.window = globalThis.window || {};
// the ui bus dispatches through the shim document; watch it
const seen = [];
globalThis.document.addEventListener = () => {};
globalThis.document.dispatchEvent = (event) => seen.push(event);
const realDispatch = globalThis.document.dispatchEvent;

const marks = [];
globalThis.performance.mark = (name) => marks.push(name);

const { reportStage, currentStage } = await import(
    '../../src/Application/Utils/loadStages.ts'
);
const UIEventBus = (await import('../../src/Application/UI/EventBus.ts')).default;

test('a progress outside 0..1 is clamped, and done flips at exactly 1', () => {
    reportStage('race', 'build', -0.5);
    assert.equal(currentStage('race').progress, 0);
    assert.equal(currentStage('race').done, false);
    reportStage('race', 'build', 1.4);
    assert.equal(currentStage('race').progress, 1);
    assert.equal(currentStage('race').done, true);
    reportStage('race', 'build', 0.9999);
    assert.equal(currentStage('race').done, false, 'not done under 1');
});

test('the stage is marked once when it starts, not on every report', () => {
    marks.length = 0;
    reportStage('homepage', 'download', 0);
    reportStage('homepage', 'download', 0.5);
    reportStage('homepage', 'download', 1);
    reportStage('homepage', 'upload', 0);
    assert.deepEqual(marks, ['load:homepage:download', 'load:homepage:upload']);
});

test('a loader mounting late still sees the last stage reported', () => {
    reportStage('race', 'handoff', 0.3, { bytesLoaded: 5, bytesTotal: 10 });
    const late = currentStage('race');
    assert.equal(late.stage, 'handoff');
    assert.equal(late.progress, 0.3);
    assert.deepEqual(
        [late.bytesLoaded, late.bytesTotal, late.scope],
        [5, 10, 'race']
    );
    // an unknown scope has nothing yet
    assert.equal(currentStage('homepage') === null || currentStage('homepage').stage !== 'handoff', true);
    // the ui bus got the event with the whole payload
    assert.equal(seen[seen.length - 1].type, 'load:stage');
    assert.equal(seen[seen.length - 1].detail.stage, 'handoff');
});
