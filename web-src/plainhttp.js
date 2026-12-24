/* Browsers keep their built-in encryption (crypto.subtle) and the clipboard for https pages and for
   this computer itself. On the game's plain Wi-Fi address (http://192.168…) they're missing, so this
   supplies the few parts Planet X uses, done in JavaScript by @noble/hashes and @noble/ciphers. It
   does nothing where the browser has its own. The camera and microphone can't be supplied this way.
   Built into web/vendor/plainhttp.js by tools/build-plainhttp.sh. */
import {sha256} from "@noble/hashes/sha2.js";
import {pbkdf2Async} from "@noble/hashes/pbkdf2.js";
import {gcm} from "@noble/ciphers/aes.js";

const bytes = x => x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
const buffer = u => u.byteOffset === 0 && u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer;
const only = (what, name) => { if (what !== name) throw new DOMException(`${what} isn't available here`, "NotSupportedError"); };

if (!crypto.subtle) Object.defineProperty(crypto, "subtle", {value: {
  async digest(algo, data){ only(algo.name || algo, "SHA-256"); return buffer(sha256(bytes(data))); },
  async importKey(format, raw, algo){
    only(format, "raw"); const name = algo.name || algo; if (name !== "PBKDF2") only(name, "AES-GCM");
    const key = {type: "secret", extractable: false, algorithm: {name}};
    Object.defineProperty(key, "raw", {value: bytes(raw).slice()}); return key; // not enumerable, so it isn't logged by accident
  },
  async deriveBits(algo, key, bits){ only(algo.name, "PBKDF2"); only(algo.hash.name || algo.hash, "SHA-256"); return buffer(await pbkdf2Async(sha256, key.raw, bytes(algo.salt), {c: algo.iterations, dkLen: bits / 8, asyncTick: 40})); },
  async encrypt(algo, key, data){ only(algo.name, "AES-GCM"); return buffer(gcm(key.raw, bytes(algo.iv), algo.additionalData ? bytes(algo.additionalData) : undefined).encrypt(bytes(data))); },
  async decrypt(algo, key, data){
    only(algo.name, "AES-GCM");
    try { return buffer(gcm(key.raw, bytes(algo.iv), algo.additionalData ? bytes(algo.additionalData) : undefined).decrypt(bytes(data))); }
    catch { throw new DOMException("The data couldn't be opened", "OperationError"); }
  },
}});

if (!navigator.clipboard) Object.defineProperty(navigator, "clipboard", {value: {
  async writeText(text){
    const t = document.createElement("textarea"), was = document.activeElement; t.value = text; t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); if (was && was.focus) was.focus();
    if (!ok) throw new DOMException("Copying isn't allowed here", "NotAllowedError");
  },
  async readText(){ throw new DOMException("Pasting with a button isn't allowed here", "NotAllowedError"); },
}});
