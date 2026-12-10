import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminSessionService } from './admin-session.service';

describe('admin preview', () => {
    describe('AdminSessionService', () => {
        let service: AdminSessionService;
        beforeEach(() => {
            localStorage.removeItem('vesa.previewSession');
            TestBed.configureTestingModule({ providers: [provideRouter([])] });
            service = TestBed.inject(AdminSessionService);
        });

        afterEach(() => localStorage.removeItem('vesa.previewSession'));

        it('opens on the all-staff sample account, separate from real sign-in', () => {
            expect(service.persona().id).toBe('staff');
            expect(service.canLeague()).toBe(true);
            expect(service.canScrims()).toBe(true);
        });

        it('treats an unknown account as signed out', () => {
            service.selectPersona('nobody');
            expect(service.session()).toBeNull();
        });

        it('gives a league admin only the league tab', () => {
            service.selectPersona('league-admin');
            expect(service.canLeague()).toBe(true);
            expect(service.canScrims()).toBe(false);
        });

        it('gives a lobby host the scrims tab without scrim_admin', () => {
            service.selectPersona('lobby-host');
            expect(service.canScrims()).toBe(true);
            expect(service.can('scrim_admin')).toBe(false);
        });

        it('gives a regular player and a signed-out visitor nothing', () => {
            service.selectPersona('player');
            expect(service.isAnyAdmin()).toBe(false);
            service.selectPersona('signed-out');
            expect(service.session()).toBeNull();
            expect(service.persona().id).toBe('signed-out');
            expect(service.isAnyAdmin()).toBe(false);
        });
    });
});
