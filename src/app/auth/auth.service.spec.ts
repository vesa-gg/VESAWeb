import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, initials, safeReturnTo } from './auth.service';
import { SAMPLE_PLAYER_ID } from './preview-accounts';

describe('AuthService', () => {
    let auth: AuthService;

    beforeEach(() => {
        localStorage.removeItem('vesa.previewSession');
        TestBed.configureTestingModule({ providers: [provideRouter([])] });
        auth = TestBed.inject(AuthService);
    });

    afterEach(() => localStorage.removeItem('vesa.previewSession'));

    it('starts signed out', () => {
        expect(auth.signedIn()).toBe(false);
        expect(auth.session()).toBeNull();
    });

    it('signs in as a sample account and keeps it across reloads', () => {
        expect(auth.completeSignIn('league-admin')).toBe(true);
        expect(auth.session()?.displayName).toBe('Preview League Admin');
        expect(auth.can('league_admin')).toBe(true);
        expect(auth.isAnyAdmin()).toBe(true);
        expect(localStorage.getItem('vesa.previewSession')).toBe('league-admin');
    });

    it('links sample accounts to the sample player profile', () => {
        auth.completeSignIn('player');
        expect(auth.session()?.playerId).toBe(SAMPLE_PLAYER_ID);
    });

    it('rejects an unknown account and signs out cleanly', () => {
        expect(auth.completeSignIn('nobody')).toBe(false);
        expect(auth.signedIn()).toBe(false);
        auth.completeSignIn('player');
        expect(auth.isAnyAdmin()).toBe(false);
        auth.signOut();
        expect(auth.signedIn()).toBe(false);
        expect(localStorage.getItem('vesa.previewSession')).toBeNull();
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
