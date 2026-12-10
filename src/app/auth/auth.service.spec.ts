import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { NhostService } from '../services/nhost.service';
import {
    AuthService,
    discordAvatarUrl,
    fetchMe,
    discordIdFromAvatarUrl,
    initials,
    readCallbackParams,
    safeReturnTo,
    sessionFromUser,
} from './auth.service';

const AVATAR = 'https://cdn.discordapp.com/avatars/123456789012345678/abcdef.png';

/** Minimal stand-in for `nhost.auth`. */
class FakeNhostAuth {
    user: { displayName: string; avatarUrl: string } | null = null;
    private listeners: Array<() => void> = [];
    signIn = vi.fn(async (_params: { provider: string; options: { redirectTo: string } }) => ({ session: null, error: null }));
    refreshSession = vi.fn(async (token: string) => {
        if (token === 'bad') {
            return { session: null, error: { status: 401, error: 'invalid-refresh-token', message: 'Invalid' } };
        }
        this.user = { displayName: 'Supreme', avatarUrl: AVATAR };
        this.emit();
        return { session: {}, error: null };
    });
    signOut = vi.fn(async () => {
        this.user = null;
        this.emit();
        return { error: null };
    });
    isAuthenticatedAsync = vi.fn(async () => this.user !== null);
    getUser = () => this.user;
    /** No token by default: /api/me is skipped and the avatar-URL fallback runs. */
    accessToken: string | null = null;
    getAccessToken = () => this.accessToken;
    onAuthStateChanged(fn: () => void) {
        this.listeners.push(fn);
        return () => undefined;
    }
    private emit() {
        this.listeners.forEach((fn) => fn());
    }
}

describe('AuthService', () => {
    let fake: FakeNhostAuth;
    let lookup: ReturnType<typeof vi.fn>;

    function create(): AuthService {
        TestBed.configureTestingModule({
            providers: [provideRouter([]), { provide: NhostService, useValue: { auth: fake, getPlayerIdByDiscordId: lookup } }],
        });
        return TestBed.inject(AuthService);
    }

    beforeEach(() => {
        fake = new FakeNhostAuth();
        lookup = vi.fn(async (id: string) => (id === '123456789012345678' ? 'player-uuid' : null));
        window.history.replaceState(null, '', '/');
    });

    it('starts signed out', async () => {
        const auth = create();
        await auth.ready;
        expect(auth.signedIn()).toBe(false);
        expect(auth.session()).toBeNull();
    });

    it('restores a stored Nhost session', async () => {
        fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
        const auth = create();
        await auth.ready;
        expect(auth.session()?.displayName).toBe('Supreme');
        expect(auth.session()?.discordId).toBe('123456789012345678');
    });

    it('starts Discord sign-in with a callback that returns to the page', () => {
        const auth = create();
        auth.signIn('/league/pinnacle');
        const [params] = fake.signIn.mock.calls[0]!;
        const redirectTo = new URL(params.options.redirectTo);
        expect(params.provider).toBe('discord');
        expect(redirectTo.origin).toBe(window.location.origin);
        expect(redirectTo.pathname).toBe('/auth/callback');
        expect(redirectTo.searchParams.get('returnTo')).toBe('/league/pinnacle');
    });

    it('never asks Nhost to return off-site', () => {
        const auth = create();
        auth.signIn('https://evil.example');
        const redirectTo = new URL(fake.signIn.mock.calls[0]![0].options.redirectTo);
        expect(redirectTo.searchParams.get('returnTo')).toBe('/');
    });

    it('exchanges the refresh token and removes it from the URL', async () => {
        window.history.replaceState(null, '', '/auth/callback?returnTo=%2Fscrims&refreshToken=tok&type=signinProvider');
        const auth = create();
        expect(await auth.completeSignIn()).toBe('signed-in');
        expect(fake.refreshSession).toHaveBeenCalledWith('tok');
        expect(window.location.search).toBe('?returnTo=%2Fscrims');
        expect(auth.session()?.displayName).toBe('Supreme');
        expect(auth.session()?.permissions).toEqual([]);
        expect(auth.isAnyAdmin()).toBe(false);
    });

    it('reports a rejected token as failed', async () => {
        window.history.replaceState(null, '', '/auth/callback?refreshToken=bad');
        const auth = create();
        expect(await auth.completeSignIn()).toBe('failed');
        expect(auth.signedIn()).toBe(false);
    });

    it('treats Discord access_denied as cancelled and other errors as failed', async () => {
        const auth = create();
        expect(await auth.completeSignIn('https://vesa.gg/auth/callback?error=access_denied')).toBe('cancelled');
        expect(await auth.completeSignIn('https://vesa.gg/auth/callback?error=invalid-request&errorDescription=x')).toBe('failed');
        expect(fake.refreshSession).not.toHaveBeenCalled();
    });

    it('accepts a revisited callback only when already signed in', async () => {
        expect(await create().completeSignIn('https://vesa.gg/auth/callback')).toBe('failed');
    });

    it('accepts a revisited callback when a session already exists', async () => {
        fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
        expect(await create().completeSignIn('https://vesa.gg/auth/callback')).toBe('signed-in');
    });

    it('links the signed-in user to their player for "My profile"', async () => {
        fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
        const auth = create();
        await auth.ready;
        await vi.waitFor(() => expect(auth.session()?.playerId).toBe('player-uuid'));
        expect(lookup).toHaveBeenCalledWith('123456789012345678');
    });

    describe('with the Worker\'s /api/me', () => {
        const ME = {
            discordId: '999999999999999999',
            playerId: 'player-from-me',
            displayName: 'Supreme (players)',
            permissions: ['scrim_admin'],
        };
        afterEach(() => vi.unstubAllGlobals());

        it('takes Discord ID, player and permissions from /api/me', async () => {
            const fetchSpy = vi.fn(async () => Response.json(ME));
            vi.stubGlobal('fetch', fetchSpy);
            fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
            fake.accessToken = 'access-token';
            const auth = create();
            await auth.ready;
            await vi.waitFor(() => expect(auth.can('scrim_admin')).toBe(true));
            expect(auth.session()).toMatchObject({
                discordId: ME.discordId,
                playerId: ME.playerId,
                displayName: ME.displayName,
            });
            expect(auth.isAnyAdmin()).toBe(true);
            expect(fetchSpy).toHaveBeenCalledWith('/api/me', { headers: { Authorization: 'Bearer access-token' } });
            expect(lookup).not.toHaveBeenCalled();
        });

        it('falls back to the avatar-URL lookup with no permissions when /api/me fails', async () => {
            vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Could not load your account' }, { status: 502 })));
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
            fake.accessToken = 'access-token';
            const auth = create();
            await auth.ready;
            await vi.waitFor(() => expect(auth.session()?.playerId).toBe('player-uuid'));
            expect(auth.session()?.permissions).toEqual([]);
        });

        it('ignores an /api/me answer that arrives after sign-out', async () => {
            let answer!: (r: Response) => void;
            vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
            fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
            fake.accessToken = 'access-token';
            const auth = create();
            await auth.ready;
            await vi.waitFor(() => expect(answer).toBeDefined());
            await auth.signOut();
            answer(Response.json(ME));
            await new Promise((r) => setTimeout(r, 0));
            expect(auth.session()).toBeNull();
        });
    });

    it('leaves playerId empty without a Discord avatar to read the ID from', async () => {
        fake.user = { displayName: 'NoAvatar', avatarUrl: 'https://s.gravatar.com/avatar/x?d=blank' };
        const auth = create();
        await auth.ready;
        expect(lookup).not.toHaveBeenCalled();
        expect(auth.session()?.playerId).toBeNull();
    });

    it('signs out', async () => {
        fake.user = { displayName: 'Supreme', avatarUrl: AVATAR };
        const auth = create();
        await auth.ready;
        await auth.signOut();
        expect(fake.signOut).toHaveBeenCalled();
        expect(auth.signedIn()).toBe(false);
    });
});

describe('auth helpers', () => {
    it('builds a session from an Nhost user', () => {
        expect(sessionFromUser({ displayName: ' Supreme ', avatarUrl: AVATAR })).toEqual({
            discordId: '123456789012345678',
            displayName: 'Supreme',
            avatarUrl: AVATAR,
            playerId: null,
            permissions: [],
        });
        expect(sessionFromUser({ displayName: '', avatarUrl: null }).displayName).toBe('Discord user');
        expect(sessionFromUser({ displayName: 'r3mainz#0', avatarUrl: null }).displayName).toBe('r3mainz');
        expect(sessionFromUser({ displayName: 'Old#1234', avatarUrl: null }).displayName).toBe('Old#1234');
    });

    it('fetchMe returns null when the Worker is not running (SPA HTML) or errors', async () => {
        const html = vi.fn(async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
        expect(await fetchMe('t', html as unknown as typeof fetch)).toBeNull();
        const down = vi.fn(async () => {
            throw new TypeError('network');
        });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(await fetchMe('t', down as unknown as typeof fetch)).toBeNull();
    });

    it('only keeps Discord CDN avatars', () => {
        expect(discordAvatarUrl(AVATAR)).toBe(AVATAR);
        expect(discordAvatarUrl('https://s.gravatar.com/avatar/x?d=blank')).toBeNull();
        expect(discordAvatarUrl(null)).toBeNull();
        expect(discordIdFromAvatarUrl('https://cdn.discordapp.com/embed/avatars/1.png')).toBeNull();
    });

    it('reads callback params from the query or the hash', () => {
        expect(readCallbackParams('https://vesa.gg/auth/callback?refreshToken=a')).toEqual({ refreshToken: 'a', error: null });
        expect(readCallbackParams('https://vesa.gg/auth/callback#refreshToken=b')).toEqual({ refreshToken: 'b', error: null });
        expect(readCallbackParams('https://vesa.gg/auth/callback?error=access_denied').error).toBe('access_denied');
    });

    it('only returns to paths on this site', () => {
        expect(safeReturnTo('/admin')).toBe('/admin');
        expect(safeReturnTo('/league/pinnacle?tab=1')).toBe('/league/pinnacle?tab=1');
        expect(safeReturnTo('https://evil.example')).toBe('/');
        expect(safeReturnTo('//evil.example')).toBe('/');
        expect(safeReturnTo('/\\evil.example')).toBe('/');
        expect(safeReturnTo('/auth/callback')).toBe('/');
        expect(safeReturnTo(null)).toBe('/');
    });

    it('makes initials from display names', () => {
        expect(initials('Preview League Admin')).toBe('PA');
        expect(initials('Supreme')).toBe('SU');
    });
});
