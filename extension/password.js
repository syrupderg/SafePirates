"use strict";

// Only a salted, slow hash of the password is stored.
const ITERATIONS = 600000;

const toHex = (bytes) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));

async function hashPassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const params = { name: "PBKDF2", hash: "SHA-256", salt, iterations };
  return toHex(await crypto.subtle.deriveBits(params, key, 256));
}

async function createLock(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return {
    salt: toHex(salt),
    iterations: ITERATIONS,
    hash: await hashPassword(password, salt, ITERATIONS),
  };
}

async function opensLock(lock, password) {
  return (await hashPassword(password, fromHex(lock.salt), lock.iterations)) === lock.hash;
}
