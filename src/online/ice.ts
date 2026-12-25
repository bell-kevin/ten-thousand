/**
 * The servers that help two phones find a path to each other.
 *
 * STUN servers tell a phone its public address, which is enough on most home
 * Wi-Fi. Mobile data (4G, 5G) often hides phones behind the carrier's own
 * network, and then the only way through is a relay (a TURN server) that
 * passes the messages along. PeerJS used to ship free relays, but those
 * servers are gone, so phones on mobile data couldn't join.
 *
 * The relay here is Metered's free Open Relay service, in its "static auth"
 * mode: no account and no key. Its login is made from a secret that Metered
 * publishes on its own page for anyone to use (the standard TURN REST scheme,
 * as used by Nextcloud Talk and Matrix servers). The game only sends small
 * moves, so it uses very little of the shared free allowance.
 * https://www.metered.ca/tools/openrelay/
 */

const RELAY_HOST = 'staticauth.openrelay.metered.ca';
const RELAY_SECRET = 'openrelayprojectsecret';
/** How long a relay login stays good, in seconds. A game night fits easily. */
const LOGIN_LIFETIME = 24 * 60 * 60;

const STUN: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

/**
 * A TURN REST login: the user name is the expiry time (Unix seconds) plus a
 * label, and the password is the base64 HMAC-SHA1 of that name under the secret.
 */
export async function relayLogin(
  nowMs: number = Date.now(),
  secret: string = RELAY_SECRET,
): Promise<{ username: string; credential: string }> {
  const username = `${Math.floor(nowMs / 1000) + LOGIN_LIFETIME}:tenk`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(username));
  return { username, credential: toBase64(new Uint8Array(signature)) };
}

/** STUN plus the free relay on every port it offers, so strict networks have a way through. */
export async function iceServers(nowMs: number = Date.now()): Promise<RTCIceServer[]> {
  try {
    const login = await relayLogin(nowMs);
    return [
      ...STUN,
      {
        urls: [
          `turn:${RELAY_HOST}:80`,
          `turn:${RELAY_HOST}:80?transport=tcp`,
          `turn:${RELAY_HOST}:443`,
          `turns:${RELAY_HOST}:443?transport=tcp`,
        ],
        ...login,
      },
    ];
  } catch {
    // No WebCrypto (an old browser, or a page not served over https): direct connections only.
    return STUN;
  }
}
