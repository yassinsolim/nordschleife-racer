// invite links: a code can only be letters and digits (8 at most), whatever
// junk lands in the ?lobby= query, and the link it builds keeps the origin
// but drops any old search and hash
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const url = 'https://yassin.app/race.html?lobby=oldcode&x=1#section';
globalThis.window = { location: new URL(url) };

const {
    sanitizeInviteCode,
    getInviteLobbyCode,
    buildInviteLink,
} = await import('../../src/Application/Racing/Multiplayer/invite.ts');

test('codes keep letters and digits only, upper case, 8 long', () => {
    assert.equal(sanitizeInviteCode('ab-cd ef GH'), 'ABCDEFGH');
    assert.equal(sanitizeInviteCode('abcdefghij'), 'ABCDEFGH');
    assert.equal(sanitizeInviteCode(null), '');
    assert.equal(sanitizeInviteCode(undefined), '');
    assert.equal(sanitizeInviteCode('..//\\<script>'), 'SCRIPT');
    assert.equal(sanitizeInviteCode('  k3y  '), 'K3Y');
});

test('the lobby code is read from the query and thrown out if junk', () => {
    assert.equal(getInviteLobbyCode(), 'OLDCODE');
    window.location = new URL('https://yassin.app/race.html?lobby=%20x%2Fe%20');
    assert.equal(getInviteLobbyCode(), 'XE');
    window.location = new URL('https://yassin.app/race.html');
    assert.equal(getInviteLobbyCode(), '');
});

test('the built link is the same page with just the code, nothing else kept', () => {
    window.location = new URL(url);
    const link = buildInviteLink('ab12');
    assert.equal(link, 'https://yassin.app/race.html?lobby=AB12');
    assert.ok(!link.includes('x=1') && !link.includes('#'));
});
