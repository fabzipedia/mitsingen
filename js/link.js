/* global Peer */
// Verbindung TV <-> Handy: WebRTC, Vermittlung über den öffentlichen PeerJS-Dienst.
// Für Tests: ?broker=host:port
const PREFIX = 'mitsingen-tv-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % 32]).join('');
export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const peerId = (code) => PREFIX + code;

export function createPeer(id) {
  const broker = new URLSearchParams(location.search).get('broker');
  const opts = {};
  if (broker) {
    const [host, port] = broker.split(':');
    Object.assign(opts, { host, port: +port, path: '/', secure: false });
  }
  return id ? new Peer(id, opts) : new Peer(opts);
}
