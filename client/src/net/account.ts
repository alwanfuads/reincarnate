import { App } from '@capacitor/app';
import { desktop, openPage } from '../app/desktop';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readPack, type Pack } from '@reincarnate/shared';
import { changed, readJourney, type Journey } from './journey';

/** Where the browser hands the player back to the app; registered in AndroidManifest.xml. */
const RETURN = 'io.github.alwanfuads.reincarnate://login';
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
/** The publishable key. It is public by design; the database rules decide what it may do. */
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export type Problem = 'wrongLogin' | 'weakPassword' | 'badEmail' | 'emailTaken' | 'confirmEmail' | 'tooMany' | 'noSignup' | 'googleFailed' | 'accountFailed';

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
  /** The browser came back from Google. Null means it worked. */
  onReturn: (result: Problem | null) => void = () => {};
  private client: Promise<SupabaseClient> | null = null;
  private user: string | null = null;
  private last: Journey | null = null;
  private busy = false;
  private packBusy = false;
  /** Number of the bag the server has. */
  private packSaved = -1;

  private get db(): Promise<SupabaseClient> {
    // Loaded on demand: guests never download it.
    return this.client ??= import('@supabase/supabase-js').then(({ createClient }) => {
      const c = createClient(URL_!, KEY!, { auth: { storageKey: 'account', flowType: 'pkce', detectSessionInUrl: false } });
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
    this.packSaved = -1;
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

  /** Whether the project has Google switched on. */
  async hasGoogle(): Promise<boolean> {
    const r = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY! } });
    return ((await r.json()) as { external?: { google?: boolean } }).external?.google === true;
  }

  /** Google refuses to run inside apps, so the phone's own browser opens and comes back with a one-time code. */
  async google(): Promise<Problem | null> {
    try {
      const { data, error } = await (await this.db).auth.signInWithOAuth({
        provider: 'google', options: { redirectTo: RETURN, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
      });
      if (error) return problem(error);
      await openPage(data.url);
      return null;
    } catch {
      return 'googleFailed';
    }
  }

  /** Listens for the way back. The app may have been closed meanwhile, so its start address counts too. */
  async watchReturn(): Promise<void> {
    let last = '';
    const take = async (url: string): Promise<void> => {
      if (!url.startsWith(RETURN) || url === last) return;
      last = url;
      const code = new URL(url).searchParams.get('code');
      // The code is useless to anybody else: it only works with the secret kept on this device.
      const answer = code ? await (await this.db).auth.exchangeCodeForSession(code).catch(() => null) : null;
      if (answer?.data.session) this.set(answer.data.session.user);
      // An address seen before is offered again after a restart; that is no failure for somebody logged in.
      else if (this.user) return;
      this.onReturn(answer?.data.session ? null : 'googleFailed');
    };
    if (desktop) {
      desktop.onLink((url) => void take(url));
      const first = await desktop.link();
      if (first) await take(first);
      return;
    }
    await App.addListener('appUrlOpen', ({ url }) => void take(url));
    const start = await App.getLaunchUrl();
    if (start) await take(start.url);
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

  /** Makes a username this account's own. Only a name somebody else has is refused; without a connection it is settled later. */
  async claim(name: string): Promise<boolean> {
    const { user } = this;
    if (!user) return true;
    try {
      const { error } = await (await this.db).from('usernames').upsert({ user_id: user, name });
      return error?.code !== '23505';
    } catch {
      return true;
    }
  }

  get id(): string | null { return this.user; }

  /** The bag and houses kept on the server, null when there are none. Throws when it cannot be reached. */
  async loadPack(): Promise<Pack | null> {
    const { user } = this;
    if (!user) return null;
    const { data, error } = await (await this.db).from('packs').select('data').eq('user_id', user).maybeSingle();
    if (error) throw new Error(error.message);
    const pack = readPack((data as { data?: unknown } | null)?.data);
    if (user === this.user) this.packSaved = pack?.n ?? -1;
    return pack;
  }

  async savePack(pack: Pack): Promise<void> {
    const { user } = this;
    const { n } = pack;
    if (!user || this.packBusy || n === this.packSaved) return;
    this.packBusy = true;
    try {
      const { error } = await (await this.db).from('packs').upsert({ user_id: user, data: pack });
      if (error) throw new Error(error.message);
      if (user === this.user) this.packSaved = n;
    } catch (e) {
      // The device keeps its own copy, and the next round tries again.
      console.warn('Saving the bag failed', e);
    } finally {
      this.packBusy = false;
    }
  }

  private report(ok: boolean): void {
    if (ok === this.saved) return;
    this.saved = ok;
    this.onChange();
  }
}
