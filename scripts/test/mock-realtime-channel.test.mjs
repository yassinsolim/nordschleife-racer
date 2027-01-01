// the mock realtime channel as one window sees it: the messages that come
// in from a peer (a join, a leave, a broadcast, a hello asking who is
// there) are each counted as received and change the presence state, the
// messages it posts of its own (a hello on subscribe, state for a newcomer,
// a join after track, a leave after untrack) are counted as sent, its own
// echo comes back ignored, and unsubscribing closes the wire for good
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

// a fake BroadcastChannel that keeps what every wire posts, per name
class FakeBroadcastChannel {
    static all = new Map();
    static posted = [];
    name;
    onmessage = null;
    constructor(name) {
        this.name = name;
        if (!FakeBroadcastChannel.all.has(name)) FakeBroadcastChannel.all.set(name, []);
        FakeBroadcastChannel.all.get(name).push(this);
    }
    postMessage(message) {
        FakeBroadcastChannel.posted.push(message);
        for (const other of FakeBroadcastChannel.all.get(this.name) || []) {
            if (other !== this && other.onmessage) other.onmessage({ data: message });
        }
    }
    close() {}
}
globalThis.BroadcastChannel = FakeBroadcastChannel;

let __mpStats;
globalThis.window = {
    location: { search: '?raceDebug=1&mpmock=1' },
    setTimeout: (cb) => {
        cb();
        return 0;
    },
    addEventListener: () => {},
    get __mpStats() {
        return __mpStats;
    },
    set __mpStats(value) {
        __mpStats = value;
    },
};
// the mock keeps its counters on window.__mpStats, the way the page reads them
const stats = () => __mpStats;

const { createMockRealtime, mockRealtimeEnabled } = await import(
    '../../src/Application/Racing/Multiplayer/mockRealtime.ts'
);

// what the module signs its own messages with: the hello it posts on
// subscribe. read before any test delivers anything (deliver also posts,
// which would otherwise take over posted[0])
let ownId = null;
const ownFrom = () => ownId;
const subscribeSnapshot = async (channel) => {
    await channel.subscribe();
    ownId = FakeBroadcastChannel.posted.find((m) => m.t === 'hello')?.from;
};
const peer = { from: 'peer-window', key: 'peer-key' };
// a peer on the same channel: a fake wire that hears and answers
const peerWire = (name) => new FakeBroadcastChannel(name);
const deliver = (channel, message) => {
    const wires = FakeBroadcastChannel.all.get(`mprt:${channel.topic}`);
    // the wire this channel opened on subscribe is the last of its name
    wires[wires.length - 1].onmessage({ data: message });
};

test('the debug switches turn the mock on', () => {
    assert.equal(mockRealtimeEnabled(), true);
});

test('a peer join is counted, kept in the state, and a leave removes it', async () => {
    FakeBroadcastChannel.all.clear();
    FakeBroadcastChannel.posted.length = 0;
    const mock = createMockRealtime();
    const channel = mock.channel('lobby1', { config: { presence: { key: 'mine' } } });
    const syncs = [];
    channel.on('presence', { event: 'sync' }, (message) => syncs.push(message.payload));
    await subscribeSnapshot(channel);
    assert.ok(typeof ownFrom() === 'string' && ownFrom(), 'the subscribe said hello');
    deliver(channel, { ...peer, t: 'join', meta: { name: 'Ann' } });
    assert.deepEqual(channel.presenceState()['peer-key'], [{ name: 'Ann' }]);
    assert.equal(syncs.length, 1, 'one sync for the join');
    assert.equal(stats().received.presence, 1);
    deliver(channel, { ...peer, t: 'leave' });
    assert.equal('peer-key' in channel.presenceState(), false);
    assert.equal(stats().received.presence, 2);
    assert.equal(syncs.length, 2, 'the leave syncs too');
    // its own join comes back to itself: ignored, not counted again
    deliver(channel, { t: 'join', from: ownFrom(), key: 'mine', meta: {} });
    assert.equal(stats().received.presence, 2, 'own echo dropped');
    assert.equal(syncs.length, 2, 'no sync for its own echo');
});

test('a peer hello is answered with the state this channel keeps', async () => {
    FakeBroadcastChannel.all.clear();
    FakeBroadcastChannel.posted.length = 0;
    const mock = createMockRealtime();
    const channel = mock.channel('lobby2', { config: { presence: { key: 'mine' } } });
    await subscribeSnapshot(channel);
    ownId = ownFrom();
    await channel.track({ name: 'mine', car: 'amg-one' });
    const before = FakeBroadcastChannel.posted.length;
    // the peer's channel asks who is there: the answer is the state
    const other = peerWire('mprt:realtime:lobby2');
    other.onmessage = () => {};
    other.postMessage({ t: 'hello', from: 'peer-a' });
    const state = FakeBroadcastChannel.posted.slice(before).find((m) => m.t === 'state');
    assert.ok(state, 'a state went out');
    assert.equal(state.key, 'mine');
    assert.deepEqual(state.meta, { name: 'mine', car: 'amg-one' });
    assert.equal(state.from, ownFrom(), 'the state is signed with the client id');
    assert.equal(stats().sent.presence, 2, 'the join and the state');
});

test('a peer broadcast lands on the listener, its own echo is dropped', async () => {
    FakeBroadcastChannel.all.clear();
    const mock = createMockRealtime();
    const channel = mock.channel('lobby3');
    const got = [];
    channel.on('broadcast', { event: 'pose' }, (message) => got.push(message.payload));
    await channel.subscribe();
    const pw = peerWire('mprt:realtime:lobby3');
    pw.postMessage({ t: 'broadcast', from: 'peer-a', event: 'pose', payload: { x: 7 } });
    assert.deepEqual(got, [{ x: 7 }]);
    assert.equal(stats().received.broadcast, 1);
    // its own send, heard again with its own client id: dropped
    await channel.send({ type: 'broadcast', event: 'pose', payload: { x: 8 } });
    // what comes back from the peers is the same pose signed with the
    // channel's own client id: receive drops it
    pw.postMessage({
        t: 'broadcast',
        from: ownFrom(),
        event: 'pose',
        payload: { x: 8 },
    });
    assert.deepEqual(got, [{ x: 7 }], 'only the peer message landed');
    assert.equal(stats().sent.broadcast, 1);
    assert.equal(stats().received.broadcast, 1);
    assert.equal(stats().byEvent['pose'], 1, 'the event count is on the send side');
});

test('unsubscribing closes the wire: nothing is received or sent after', async () => {
    FakeBroadcastChannel.all.clear();
    const mock = createMockRealtime();
    const channel = mock.channel('lobby4');
    await channel.subscribe();
    await channel.track({ name: 'x' });
    const sentBefore = stats().sent.presence;
    await channel.unsubscribe();
    const after = FakeBroadcastChannel.posted.length;
    const pw = peerWire('mprt:realtime:lobby4');
    pw.postMessage({ t: 'broadcast', from: 'peer-a', event: 'pose', payload: 1 });
    pw.postMessage({ t: 'hello', from: 'peer-a' });
    // the dead channel posts nothing of its own (its goodbye already went)
    const seen = FakeBroadcastChannel.posted.slice(after);
    assert.deepEqual(
        seen.filter((m) => m.from === ownFrom() && m.t !== 'hello'),
        [],
        'the closed wire posts nothing'
    );
    assert.ok(stats().sent.presence > sentBefore, 'the goodbye was sent');
});
