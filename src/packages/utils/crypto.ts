import { md5 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hmac } from "@noble/hashes/hmac.js";
import { cbc } from "@noble/ciphers/aes.js";
import { bytesToHex, bytesToUtf8, randomBytes, utf8ToBytes } from "@noble/ciphers/utils.js";

const OPENSSL_SALTED_PREFIX = utf8ToBytes("Salted__");
const OPENSSL_SALT_LENGTH = 8;
export const AES_BLOCK_SIZE = 16;
const EVP_KEY_IV_LENGTH = 48;

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function md5Hex(data: string | Uint8Array): string {
  return bytesToHex(md5(typeof data === "string" ? utf8ToBytes(data) : data));
}

export function sha256Hex(data: string | Uint8Array): string {
  return bytesToHex(sha256(typeof data === "string" ? utf8ToBytes(data) : data));
}

export function hmacSha256Hex(data: string | Uint8Array, key: string | Uint8Array): string {
  const messageBytes = typeof data === "string" ? utf8ToBytes(data) : data;
  const keyBytes = typeof key === "string" ? utf8ToBytes(key) : key;
  return bytesToHex(hmac(sha256, keyBytes, messageBytes));
}

function evpBytesToKey(passphrase: string, salt: Uint8Array, keyIvLength: number): Uint8Array {
  const passphraseBytes = utf8ToBytes(passphrase);
  const blocks: Uint8Array[] = [];
  let previous = new Uint8Array(0);
  let produced = 0;

  while (produced < keyIvLength) {
    previous = md5(concatBytes(previous, passphraseBytes, salt));
    blocks.push(previous);
    produced += previous.length;
  }

  return concatBytes(...blocks).subarray(0, keyIvLength);
}

export function aesEncryptOpenSsl(plaintext: string, passphrase: string): string {
  const salt = randomBytes(OPENSSL_SALT_LENGTH);
  const keyIv = evpBytesToKey(passphrase, salt, EVP_KEY_IV_LENGTH);
  const key = keyIv.subarray(0, 32);
  const iv = keyIv.subarray(32, EVP_KEY_IV_LENGTH);

  const ciphertext = cbc(key, iv).encrypt(utf8ToBytes(plaintext));
  return bytesToBase64(concatBytes(OPENSSL_SALTED_PREFIX, salt, ciphertext));
}

export function aesDecryptOpenSsl(ciphertext: string, passphrase: string): string {
  const payload = base64ToBytes(ciphertext);
  const prefixLength = OPENSSL_SALTED_PREFIX.length;

  const hasSaltedPrefix =
    payload.length >= prefixLength + OPENSSL_SALT_LENGTH &&
    OPENSSL_SALTED_PREFIX.every((byte, index) => payload[index] === byte);

  const salt = hasSaltedPrefix ? payload.subarray(prefixLength, prefixLength + OPENSSL_SALT_LENGTH) : new Uint8Array(0);
  const body = payload.subarray(hasSaltedPrefix ? prefixLength + OPENSSL_SALT_LENGTH : 0);

  const keyIv = evpBytesToKey(passphrase, salt, EVP_KEY_IV_LENGTH);
  const plaintext = cbc(keyIv.subarray(0, 32), keyIv.subarray(32, EVP_KEY_IV_LENGTH)).decrypt(body);
  return bytesToUtf8(plaintext);
}
