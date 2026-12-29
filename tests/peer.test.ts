import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OLDER_HOST, SERVER_DOWN, whyNot } from '../src/online/peer.ts';

test('says what to do when a phone can’t join', () => {
  // The server knows the room, but nobody answers on either way: an older version of the page, most likely.
  assert.equal(whyNot('blocked', 'nobody'), OLDER_HOST);
  assert.match(OLDER_HOST, /reload/);
  assert.match(whyNot('nobody', 'nobody'), /No game has that code/);
  assert.match(whyNot('nobody', 'boards'), /No game has that code/);
  assert.match(whyNot('server', 'nobody'), /No game has that code/);
  assert.equal(whyNot('server', 'boards'), SERVER_DOWN);
  assert.match(whyNot('blocked', 'boards'), /same Wi-Fi/);
  assert.match(whyNot('browser', 'boards'), /This browser/);
});
