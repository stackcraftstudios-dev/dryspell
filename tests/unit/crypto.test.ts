import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken, generateEncryptionKey } from "@/lib/gmail/crypto";

describe("token encryption vault (AES-256-GCM)", () => {
  it("round-trips a token with a generated base64 key", () => {
    const key = generateEncryptionKey();
    const secret = "1//0gFAKE_REFRESH_TOKEN_FOR_TEST_ONLY";
    const encrypted = encryptToken(secret, key);

    expect(encrypted).not.toContain(secret);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(decryptToken(encrypted, key)).toBe(secret);
  });

  it("produces unique ciphertexts for identical inputs (random IV)", () => {
    const key = generateEncryptionKey();
    const a = encryptToken("same-token", key);
    const b = encryptToken("same-token", key);
    expect(a).not.toBe(b);
  });

  it("rejects tampered ciphertext", () => {
    const key = generateEncryptionKey();
    const encrypted = encryptToken("secret-token", key);
    const parts = encrypted.split(":");
    parts[3] = parts[3]!.slice(0, -1) + (parts[3]!.endsWith("A") ? "B" : "A");
    expect(() => decryptToken(parts.join(":"), key)).toThrow();
  });

  it("rejects decryption with wrong key", () => {
    const keyA = generateEncryptionKey();
    const keyB = generateEncryptionKey();
    const encrypted = encryptToken("secret-token", keyA);
    expect(() => decryptToken(encrypted, keyB)).toThrow();
  });
});
