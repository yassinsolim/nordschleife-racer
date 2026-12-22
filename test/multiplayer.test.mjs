import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import MultiplayerService from '../src/Application/Racing/Multiplayer/MultiplayerService.ts';
import { carOptions, defaultCarId } from '../src/Application/carOptions.ts';
import { setupHost } from './support.mjs';

const carId = carOptions[1].id;
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Mirrors the parts of supabase-js realtime channels the service relies on. */
class FakeChannel {
    constructor(name) {
        this.topic = `realtime:${name}`;
        this.handlers = new Map();
        this.presence = {};
        this.sent = [];
        this.tracked = [];
        this.track = async (payload) => void this.tracked.push(payload);
        this.untrack = async () => 'ok';
    }
    on(type, { event }, handler) {
        this.handlers.set(`${type}:${event}`, handler);
        return this;
    }
    subscribe(onStatus) {
        this.setStatus = onStatus;
        return this;
    }
    presenceState() {
        return this.presence;
    }
    async send(message) {
        this.sent.push(message);
        return 'ok';
    }
    receive(event, payload) {
        this.handlers.get(`broadcast:${event}`)({ payload });
    }
    syncPresence(...sessionIds) {
        this.presence = Object.fromEntries(
            sessionIds.map((id) => [id, [{ session_id: id, name: id, car_id: carId }]])
        );
        this.handlers.get('presence:sync')();
    }
}

class FakeClient {
    channels = [];
    removed = [];
    channel(name) {
        const existing = this.channels.find(({ topic }) => topic === `realtime:${name}`);
        if (existing) return existing;
        const channel = new FakeChannel(name);
        this.channels.push(channel);
        return channel;
    }
    getChannels() {
        return this.channels;
    }
    async removeChannel(channel) {
        this.removed.push(channel);
        this.channels = this.channels.filter((entry) => entry !== channel);
        channel.setStatus?.('CLOSED');
        return 'ok';
    }
}

const createService = () => {
    const service = new MultiplayerService();
    const client = new FakeClient();
    service.supabase = client;
    service.supported = true;
    service.initialized = true;
    return { service, client };
};

const joinLobby = async (code = 'ABCD') => {
    const { service, client } = createService();
    const joining = service.joinLobby(code, 'Me', carId);
    await tick();
    const channel = client.channels[0];
    channel.setStatus('SUBSCRIBED');
    assert.equal((await joining).ok, true);
    return { service, client, channel };
};

const telemetry = (sentAtMs, x, extra = {}) => ({
    session_id: 'peer',
    name: 'Peer',
    car_id: carId,
    speed_kph: 100,
    lap_progress: 0.5,
    lap_time_ms: 1000,
    position: [x, 0, 0],
    quaternion: [0, 0, 0, 1],
    gear: 3,
    drift_intensity: 0,
    sent_at: new Date(sentAtMs).toISOString(),
    ...extra,
});

const peerOf = (service) =>
    service.getState().players.find((player) => player.sessionId === 'peer');

beforeEach(() => setupHost());

test('a peer whose clock is an hour behind stays in the lobby', async () => {
    const { service, channel } = await joinLobby();
    channel.syncPresence('peer');
    channel.receive('telemetry', telemetry(Date.now() - 3_600_000, 10));
    service.update();
    assert.deepEqual(peerOf(service)?.position, [10, 0, 0]);
});

test('late packets do not move a peer backwards', async () => {
    const { service, channel } = await joinLobby();
    const now = Date.now();
    channel.receive('telemetry', telemetry(now, 20));
    channel.receive('telemetry', telemetry(now - 80, 10));
    assert.deepEqual(peerOf(service).position, [20, 0, 0]);
    channel.receive('telemetry', telemetry(now + 80, 30));
    assert.deepEqual(peerOf(service).position, [30, 0, 0]);
});

test('a peer whose clock is set back keeps updating', async () => {
    const { service, channel } = await joinLobby();
    const now = Date.now();
    channel.receive('telemetry', telemetry(now, 20));
    channel.receive('telemetry', telemetry(now - 60_000, 30));
    assert.deepEqual(peerOf(service).position, [30, 0, 0]);
});

test('a silent peer leaves the track but stays in the lobby', async (t) => {
    const { service, channel } = await joinLobby();
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    channel.syncPresence('peer');
    channel.receive('telemetry', telemetry(Date.now(), 10));
    t.mock.timers.tick(31_000);
    service.update();
    assert.equal(peerOf(service)?.position, null);
    channel.receive('telemetry', telemetry(Date.now(), 40));
    assert.deepEqual(peerOf(service).position, [40, 0, 0]);
});

test('a dropped connection is reported and announced again after it returns', async () => {
    const { service, channel } = await joinLobby();
    const trackedBefore = channel.tracked.length;
    channel.setStatus('CHANNEL_ERROR');
    assert.equal(service.getState().connected, false);
    assert.ok(service.getState().error);
    channel.setStatus('SUBSCRIBED');
    assert.equal(service.getState().connected, true);
    assert.equal(service.getState().error, null);
    assert.equal(channel.tracked.length, trackedBefore + 1);
});

test('a channel closed by the server returns the player to solo', async () => {
    const { service, client, channel } = await joinLobby();
    channel.setStatus('CLOSED');
    await tick();
    const { mode, connected, players } = service.getState();
    assert.deepEqual({ mode, connected, players: players.length }, {
        mode: 'solo',
        connected: false,
        players: 0,
    });
    assert.equal(client.channels.length, 0);
});

test('joining removes a leftover channel for the same lobby', async () => {
    const { service, client } = createService();
    const leftover = client.channel(`${service.lobbyChannelPrefix}:ABCD`);
    const joining = service.joinLobby('ABCD', 'Me', carId);
    await tick();
    assert.deepEqual(client.removed, [leftover]);
    client.channels[0].setStatus('SUBSCRIBED');
    assert.equal((await joining).ok, true);
});

test('leaving while a join is finishing does not end up connected', async () => {
    const { service, client } = createService();
    const joining = service.joinLobby('ABCD', 'Me', carId);
    await tick();
    const channel = client.channels[0];
    let finishTrack;
    channel.track = () => new Promise((resolve) => (finishTrack = resolve));
    channel.setStatus('SUBSCRIBED');
    await tick();
    await service.leaveLobby();
    finishTrack();
    assert.equal((await joining).ok, false);
    assert.equal(service.getState().connected, false);
    assert.equal(client.channels.length, 0);
});

test('a slow leave does not undo the lobby joined after it', async () => {
    const { service, client, channel } = await joinLobby();
    let finishUntrack;
    channel.untrack = () => new Promise((resolve) => (finishUntrack ??= resolve));
    const leaving = service.setSoloMode('Me', carId);
    const joining = service.joinLobby('WXYZ', 'Me', carId);
    await tick();
    const next = client.channels.find(({ topic }) => topic.endsWith('WXYZ'));
    if (next) {
        next.setStatus('SUBSCRIBED');
        await joining;
    }
    finishUntrack();
    await leaving;
    assert.ok(next, 'the new join waited for the old channel to close');
    assert.equal(service.getState().mode, 'lobby');
    assert.equal(service.channel, next);
});

test('malformed peer data is rejected or replaced with safe values', async () => {
    const { service, channel } = await joinLobby();
    const hostile = { toString: 1, valueOf: 1 };
    channel.receive('telemetry', null);
    channel.receive('telemetry', telemetry(Date.now(), 1, { session_id: hostile }));
    channel.receive(
        'telemetry',
        telemetry(Date.now(), 1, {
            name: hostile,
            car_id: 'constructor',
            speed_kph: hostile,
            sent_at: hostile,
            position: [hostile, 0, 0],
        })
    );
    channel.receive('profile', { session_id: 'peer', name: hostile, car_id: '__proto__' });
    const peer = peerOf(service);
    assert.equal(peer.carId, defaultCarId);
    assert.equal(peer.name, 'Driver');
    assert.equal(peer.speedKph, 0);
    assert.equal(peer.position, null);
});

test('a lap without a usable time never reaches the lobby board', async () => {
    const { service, channel } = await joinLobby();
    for (const lap_time_ms of [null, 'fast', -5, 0, undefined]) {
        channel.receive('lap_submitted', { id: 'lap', session_id: 'peer', lap_time_ms });
    }
    assert.deepEqual(service.getState().laps, []);
    channel.receive('lap_submitted', { id: 'ok', session_id: 'peer', lap_time_ms: 400_000 });
    assert.equal(service.getState().laps[0].lapTimeMs, 400_000);
});
