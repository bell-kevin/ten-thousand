/**
 * The servers that help two phones find a direct path to each other: they
 * tell a phone its public address, which is enough on most home Wi-Fi. Mobile
 * data (4G, 5G) often hides phones behind the carrier's own network, and then
 * no direct path exists. That's what the backup way is for (see backup.ts).
 *
 * They're run by Google and Cloudflare, are free, and need no account.
 */
export const ADDRESS_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
