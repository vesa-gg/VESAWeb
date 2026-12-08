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

    it('gives a league admin only the league tab', () => {
      service.selectPersona('league-admin');
      expect(service.canLeague()).toBeTrue();
      expect(service.canScrims()).toBeFalse();
    });

    it('gives a lobby host the scrims tab without scrim_admin', () => {
      service.selectPersona('lobby-host');
      expect(service.canScrims()).toBeTrue();
      expect(service.can('scrim_admin')).toBeFalse();
    });

    it('gives a regular player and a signed-out visitor nothing', () => {
      service.selectPersona('player');
      expect(service.isAnyAdmin()).toBeFalse();
      service.selectPersona('signed-out');
      expect(service.session()).toBeNull();
      expect(service.persona().id).toBe('signed-out');
      expect(service.isAnyAdmin()).toBeFalse();
    });
  });
});
