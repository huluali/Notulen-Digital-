const VAULT_VERIFICATION_MAGIC = 'NOTULA_E2EE_VERIFIED_V1';
const PBKDF2_ITERATIONS = 310000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function generateSalt(): string {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

export async function deriveAesKey(
  passphrase: string,
  saltBase64: string
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const saltBytes = fromBase64(saltBase64);

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createVaultVerification(
  key: CryptoKey,
  saltBase64: string
): Promise<{ checkIv: string; checkCipher: string; fingerprint: string }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoder = new TextEncoder();
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoder.encode(VAULT_VERIFICATION_MAGIC)
  );
  const checkIv = toBase64(iv);
  const checkCipher = toBase64(new Uint8Array(encrypted));
  const fingerprint = await computeVaultFingerprint(saltBase64, checkCipher);
  return { checkIv, checkCipher, fingerprint };
}

export async function verifyVaultPassphrase(
  passphrase: string,
  saltBase64: string,
  checkIv: string,
  checkCipher: string
): Promise<CryptoKey | null> {
  try {
    const key = await deriveAesKey(passphrase, saltBase64);
    const iv = fromBase64(checkIv);
    const cipherBytes = fromBase64(checkCipher);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes)
    );
    const text = new TextDecoder().decode(decrypted);
    if (text === VAULT_VERIFICATION_MAGIC) {
      return key;
    }
    return null;
  } catch {
    return null;
  }
}

export async function computeVaultFingerprint(
  saltBase64: string,
  material: string
): Promise<string> {
  const data = new TextEncoder().encode(`${saltBase64}:${material}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest).slice(0, 8);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export async function encryptJSON<T>(
  key: CryptoKey,
  data: T
): Promise<{ iv: string; ciphertext: string }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptJSON<T>(
  key: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string
): Promise<T> {
  const iv = fromBase64(ivBase64);
  const cipher = fromBase64(ciphertextBase64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipher)
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export async function encryptBinary(
  key: CryptoKey,
  buffer: ArrayBuffer
): Promise<{ iv: string; ciphertext: ArrayBuffer }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    buffer
  );
  return { iv: toBase64(iv), ciphertext };
}

export async function decryptBinary(
  key: CryptoKey,
  ivBase64: string,
  ciphertext: ArrayBuffer
): Promise<ArrayBuffer> {
  const iv = fromBase64(ivBase64);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    ciphertext
  );
}
