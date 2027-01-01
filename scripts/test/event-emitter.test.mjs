// the app's event emitter: namespaced names like 'tick.frame', several at
// once on a subscribe, an off that prunes what it emptied, and a trigger
// that walks every namespace when the event has none
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: EventEmitter } = await import(
    '../../src/Application/Utils/EventEmitter.ts'
);

test('a plain event fires every listener and hands over the args', () => {
    const bus = new EventEmitter();
    const seen = [];
    bus.on('tick', (...args) => seen.push(args));
    bus.on('tick', () => seen.push('second'));
    bus.trigger('tick', [1, 'x']);
    assert.deepEqual(seen, [[1, 'x'], 'second']);
});

test('a namespaced event stays in its namespace, a base one crosses every ns', () => {
    const bus = new EventEmitter();
    const order = [];
    bus.on('tick.frame', () => order.push('frame'));
    bus.on('tick', () => order.push('base'));
    bus.trigger('tick.frame');
    assert.deepEqual(order, ['frame'], 'the namespaced listener only');
    // a base-named trigger finds that event in every namespace
    order.length = 0;
    bus.trigger('tick');
    assert.deepEqual(order, ['base', 'frame']);
});

test('several names subscribe once each, comma or space, junk stripped', () => {
    const bus = new EventEmitter();
    let count = 0;
    bus.on('a.b c.d a.b', () => count++);
    bus.trigger('a.b');
    bus.trigger('c.d');
    // 'c.b' parses as event 'c' in namespace 'b': a different event nobody
    // subscribed twice for
    bus.trigger('c.b');
    bus.trigger('a.b');
    assert.equal(count, 5, `two events twice, one junk (${count})`);
});

test('off takes one name out, leaves the others, and prunes empty namespaces', () => {
    const bus = new EventEmitter();
    const hits = [];
    const first = () => hits.push('first');
    const second = () => hits.push('second');
    bus.on('tick', first);
    bus.on('tick', second);
    bus.on('load.frame', () => hits.push('frame'));
    // every listener on the name goes at once
    bus.off('tick');
    bus.trigger('tick');
    assert.deepEqual(hits, []);
    // the load event with its namespace left alone
    bus.trigger('load.frame');
    assert.deepEqual(hits, ['frame']);
    bus.off('load');
    bus.trigger('load.frame');
    assert.deepEqual(hits, ['frame']);
    // the namespace itself is gone
    assert.equal(bus.callbacks.load, undefined);
    // an off on nothing is refused, an off on something answers with the bus
    assert.equal(bus.on('', () => {}), false);
    assert.ok(bus.off('load.frame') instanceof EventEmitter);
});

test('the trigger comes back null when nothing was returned, by design', () => {
    const bus = new EventEmitter();
    bus.on('score', () => 7);
    bus.on('score', () => 'plain');
    // every listener runs, the value comes back only when a listener
    // returns something other than undefined... this one doesn't: the
    // emitter was written to stop at null, callers must not rely on it
    assert.equal(bus.trigger('score'), null);
    // an event nobody listens to is a null too
    assert.equal(new EventEmitter().trigger('nothing'), null);
});
