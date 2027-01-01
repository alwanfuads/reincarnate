import type { SupabaseClient } from '@supabase/supabase-js';
import { changed, readJourney, type Journey } from './journey';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
/** The publishable key. It is public by design; the database rules decide what it may do. */
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export type Problem = 'wrongLogin' | 'weakPassword' | 'badEmail' | 'emailTaken' | 'confirmEmail' | 'tooMany' | 'noSignup' | 'accountFailed';

const PROBLEMS: Record<string, Problem> = {
  invalid_credentials: 'wrongLogin', weak_password: 'weakPassword', validation_failed: 'badEmail', email_address_invalid: 'badEmail',
  email_address_not_authorized: 'noSignup', user_already_exists: 'emailTaken', email_exists: 'emailTaken', email_not_confirmed: 'confirmEmail',
  over_request_rate_limit: 'tooMany', over_email_send_rate_limit: 'tooMany', signup_disabled: 'noSignup', email_provider_disabled: 'noSignup',
};
const problem = (e: { code?: string | undefined }): Problem => PROBLEMS[e.code ?? ''] ?? 'accountFailed';

/** Optional account that keeps the journey on the server. Playing never depends on it. */
export class Account {
  static readonly available = !!URL_ && !!KEY;
  email: string | null = null;
  /** False after a save did not get through. */
  saved = true;
  onChange: () => void = () => {};
  private client: Promise<SupabaseClient> | null = null;
  private user: string | null = null;
  private last: Journey | null = null;
  private busy = false;

  private get db(): Promise<SupabaseClient> {
    // Loaded on demand: guests never download it.
    return this.client ??= import('@supabase/supabase-js').then(({ createClient }) => {
      const c = createClient(URL_!, KEY!, { auth: { storageKey: 'account' } });
      c.auth.onAuthStateChange((event) => {
        // Also fires when another tab logs out, or the session can no longer be renewed.
        if (event === 'SIGNED_OUT') this.set(null);
      });
      return c;
    }).catch((e: unknown) => {
      this.client = null;
      throw e;
    });
  }

  private set(user: { id: string; email?: string | undefined } | null): void {
    this.user = user?.id ?? null;
    this.email = user ? user.email ?? '' : null;
    this.last = null;
    this.saved = true;
    this.onChange();
  }

  /** Picks up the session of an earlier visit. */
  async resume(): Promise<void> {
    const { data } = await (await this.db).auth.getSession();
    if (data.session) this.set(data.session.user);
  }

  async enter(mode: 'login' | 'register', email: string, password: string): Promise<Problem | null> {
    try {
      const { auth } = await this.db;
      const { data, error } = mode === 'login' ? await auth.signInWithPassword({ email, password }) : await auth.signUp({ email, password });
      if (error) return problem(error);
      if (!data.session) return 'confirmEmail';
      this.set(data.session.user);
      return null;
    } catch {
      return 'accountFailed';
    }
  }

  async logout(): Promise<void> {
    await (await this.db).auth.signOut({ scope: 'local' }).catch(() => {});
    this.set(null);
  }

  /** Erases the account and its journey. Returns whether it worked. */
  async erase(): Promise<boolean> {
    try {
      const { error } = await (await this.db).rpc('delete_account');
      if (error) return false;
      await this.logout();
      return true;
    } catch {
      return false;
    }
  }

  /** The stored journey, null when there is none. Throws when it cannot be reached. */
  async load(): Promise<Journey | null> {
    const { user } = this;
    if (!user) return null;
    const { data, error } = await (await this.db).from('saves').select('name,hero,x,z,yaw').eq('user_id', user).maybeSingle();
    if (error) throw new Error(error.message);
    const journey = readJourney(data);
    if (user === this.user) this.last = journey;
    return journey;
  }

  async save(j: Journey): Promise<void> {
    const { user } = this;
    if (!user || this.busy || !changed(this.last, j)) return;
    this.busy = true;
    try {
      const { error } = await (await this.db).from('saves').upsert({ user_id: user, ...j });
      if (error) throw new Error(error.message);
      if (user !== this.user) return;
      this.last = j;
      this.report(true);
    } catch (e) {
      console.warn('Saving failed', e);
      if (user === this.user) this.report(false);
    } finally {
      this.busy = false;
    }
  }

  private report(ok: boolean): void {
    if (ok === this.saved) return;
    this.saved = ok;
    this.onChange();
  }
}
