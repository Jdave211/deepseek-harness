/** Main-owned login filling: exact origin, unambiguous visible fields, no form submission. @module */

/**
 * Build the script dispatched directly by Main to its owned guest; callers must never log the source.
 * @param origin - origin captured before the native login picker opened.
 * @param username - imported username; absent for legacy manually named passwords.
 * @param password - secret decrypted inside Main.
 * @returns a guest script returning only a success boolean.
 */
export function browserLoginScript(origin: string, username: string | undefined, password: string): string {
  return `(() => {
    if (location.origin !== ${JSON.stringify(origin)}) return false;
    const visible = e => !e.disabled && !e.readOnly && e.getClientRects().length > 0;
    const passwords = [...document.querySelectorAll('input[type="password"]')].filter(visible);
    if (passwords.length > 1) return false;
    const pass = passwords[0];
    if (pass?.autocomplete === 'new-password') return false;
    const root = pass?.form || document;
    const named = [...root.querySelectorAll('input[autocomplete="username"], input[type="email"]')].filter(visible);
    const candidates = named.length > 0 ? named : [...root.querySelectorAll('input[type="text"], input:not([type])')].filter(visible);
    if (candidates.length > 1 || (!pass && (named.length !== 1 || ${username === undefined}))) return false;
    const set = (field, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    if (candidates[0] && ${username !== undefined}) set(candidates[0], ${JSON.stringify(username)});
    if (!pass) return true;
    if (location.origin !== ${JSON.stringify(origin)} || !pass.isConnected) return false;
    set(pass, ${JSON.stringify(password)});
    return true;
  })()`
}
