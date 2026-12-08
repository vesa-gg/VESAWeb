import { TestBed } from '@angular/core/testing';
import { AdminSessionService, adminPreviewEnabled } from './admin-session.service';

describe('admin preview', () => {
  it('is enabled on localhost and dev.vesa.gg only', () => {
    expect(adminPreviewEnabled('localhost')).toBeTrue();
    expect(adminPreviewEnabled('dev.vesa.gg')).toBeTrue();
    expect(adminPreviewEnabled('vesa.gg')).toBeFalse();
    expect(adminPreviewEnabled('www.vesa.gg')).toBeFalse();
  });

  describe('AdminSessionService', () => {
    let service: AdminSessionService;
    beforeEach(() => {
      TestBed.configureTestingModule({});
      service = TestBed.inject(AdminSessionService);
    });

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
      expect(service.isAnyAdmin()).toBeFalse();
    });
  });
});
