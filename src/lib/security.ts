// Client-side SHA-256 password hashing helper (Web Crypto API)
// Default initial passwords (editable anytime by Admin inside Workers & Passwords)
export const DEFAULT_WORKER_PASSWORD = 'worker123';
export const DEFAULT_ADMIN_PASSWORD = 'admin123';

export async function hashPortalPassword(password: string): Promise<string> {
  const normalized = password.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`ayush_enterprise_salt::${normalized}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const bytes = Array.from(new Uint8Array(hashBuffer));
    return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic encoding for very old insecure contexts
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i);
    hash |= 0;
  }
  return `legacy_${Math.abs(hash).toString(16)}`;
}

export async function verifyPortalPassword(input: string, storedHash?: string): Promise<boolean> {
  if (!storedHash) return false;
  const computed = await hashPortalPassword(input);
  return computed === storedHash;
}
