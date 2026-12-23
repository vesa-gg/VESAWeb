import { Component, ElementRef, HostListener, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';

import { RouterModule } from '@angular/router';
import { environment } from '../../../environments/environment';
import { CURRENT_SEASON, formatTickerDate } from '../../config/season';
import { AuthService, initials } from '../../auth/auth.service';
import { CurrentApplicationService } from '../../services/current-application.service';
import { LeagueApplicationService } from '../../services/league-application.service';
import { LeagueSeasonService } from '../../services/league-season.service';

@Component({
    selector: 'app-header',
    imports: [RouterModule],
    template: `
    <div class="ticker">
      <div class="wrap ticker-row">
        <span class="ticker-left"><b>VESA</b> // VIRTUAL ESPORTS ASSOCIATION</span>
        <span class="ticker-right">
          <span class="live" [class.open]="signupsOpen()" aria-hidden="true">●</span> {{ ticker().text }} <b>{{ ticker().value }}</b>
        </span>
      </div>
    </div>

    <header class="bar">
      <div class="wrap bar-row">
        <a routerLink="/home" class="brand" aria-label="VESA home" (click)="closeNav()">
          <img src="WhiteVesaLogoTransparent.png" alt="" class="brand-logo" />
          <span class="brand-mark">VES<em>A</em></span>
          <span class="brand-sub">Apex League</span>
        </a>

        <nav class="links" aria-label="Primary">
          <a routerLink="/league" routerLinkActive="active">League</a>
          <a routerLink="/scrims" routerLinkActive="active">Scrims</a>
          @if (environment.features.vtsPage) {
            <a routerLink="/vts" routerLinkActive="active">VTS</a>
          }
          @if (environment.features.playersLeaderboard) {
            <a routerLink="/players" routerLinkActive="active">Players</a>
          }
          <a routerLink="/games" routerLinkActive="active">Games</a>
          @if (environment.features.ratingsLeaderboard) {
            <a routerLink="/ratings" routerLinkActive="active">Ratings</a>
          }
        </nav>

        <a
          class="btn primary small register"
          routerLink="/league/signup"
        >Register</a>

        @if (environment.features.discordLogin && (environment.features.headerSignIn || auth.session())) {
          @if (auth.session(); as s) {
            <div class="account">
              <button
                type="button"
                class="avatar-btn"
                (click)="toggleAccountMenu()"
                [attr.aria-expanded]="isAccountMenuOpen"
                aria-haspopup="menu"
                [attr.aria-label]="'Account menu for ' + s.displayName"
              >
                <span class="avatar" aria-hidden="true">
                  @if (s.avatarUrl) { <img [src]="s.avatarUrl" alt="" /> } @else { {{ initialsOf(s.displayName) }} }
                </span>
              </button>
              @if (isAccountMenuOpen) {
                <div class="account-menu" role="menu">
                  <div class="account-who">
                    <span class="account-name">{{ s.displayName }}</span>
                    <span class="account-sub">Signed in with Discord</span>
                  </div>
                  @if (environment.features.playerStats && s.playerId) {
                    <a role="menuitem" [routerLink]="['/players', s.playerId]" (click)="closeAccountMenu()">My profile</a>
                  }
                  @if (currentApplication.hasApplication()) {
                    <a role="menuitem" routerLink="/league/application" (click)="closeAccountMenu()">My application</a>
                  }
                  @if (environment.features.adminSeasons && (auth.can('league_admin') || auth.can('manage_seasons'))) {
                    <a role="menuitem" routerLink="/admin/seasons" (click)="closeAccountMenu()">League seasons</a>
                  }
                  @if (environment.features.adminSignupRequests && auth.can('manage_signups_league')) {
                    <a role="menuitem" routerLink="/admin/signup-requests" (click)="closeAccountMenu()">Signup requests</a>
                  }
                  @if (environment.features.adminPreview) {
                    <a role="menuitem" routerLink="/admin" (click)="closeAccountMenu()">Admin tools</a>
                  }
                  <button type="button" role="menuitem" (click)="signOut()">Sign out</button>
                </div>
              }
            </div>
          } @else {
            <button type="button" class="btn ghost small sign-in" (click)="auth.signIn()">Sign in</button>
          }
        }

        <button
          class="mobile-toggle"
          type="button"
          (click)="toggleNav()"
          [attr.aria-expanded]="isNavOpen"
          aria-label="Toggle navigation"
        >
          <span class="hamburger"></span>
          <span class="hamburger"></span>
          <span class="hamburger"></span>
        </button>
      </div>

      <nav class="mobile-menu" [class.open]="isNavOpen" aria-label="Primary mobile">
        <a routerLink="/league" routerLinkActive="active" (click)="closeNav()">League</a>
        <a routerLink="/scrims" routerLinkActive="active" (click)="closeNav()">Scrims</a>
        @if (environment.features.vtsPage) {
          <a routerLink="/vts" routerLinkActive="active" (click)="closeNav()">VTS</a>
        }
        @if (environment.features.playersLeaderboard) {
          <a routerLink="/players" routerLinkActive="active" (click)="closeNav()">Players</a>
        }
        <a routerLink="/games" routerLinkActive="active" (click)="closeNav()">Games</a>
        @if (environment.features.ratingsLeaderboard) {
          <a routerLink="/ratings" routerLinkActive="active" (click)="closeNav()">Ratings</a>
        }
        <a
          class="btn primary small"
          routerLink="/league/signup"
          (click)="closeNav()"
        >Register</a>
        @if (environment.features.discordLogin && (environment.features.headerSignIn || auth.session())) {
          @if (auth.session(); as s) {
            <div class="mobile-account">
              <span class="avatar" aria-hidden="true">{{ initialsOf(s.displayName) }}</span>
              <span>{{ s.displayName }}</span>
            </div>
            @if (environment.features.playerStats && s.playerId) {
              <a [routerLink]="['/players', s.playerId]" routerLinkActive="active" (click)="closeNav()">My profile</a>
            }
            @if (currentApplication.hasApplication()) {
              <a routerLink="/league/application" routerLinkActive="active" (click)="closeNav()">My application</a>
            }
            @if (environment.features.adminSeasons && (auth.can('league_admin') || auth.can('manage_seasons'))) {
              <a routerLink="/admin/seasons" routerLinkActive="active" (click)="closeNav()">League seasons</a>
            }
            @if (environment.features.adminSignupRequests && auth.can('manage_signups_league')) {
              <a routerLink="/admin/signup-requests" routerLinkActive="active" (click)="closeNav()">Signup requests</a>
            }
            @if (environment.features.adminPreview) {
              <a routerLink="/admin" routerLinkActive="active" (click)="closeNav()">Admin tools</a>
            }
            <button type="button" class="btn ghost small" (click)="signOut()">Sign out</button>
          } @else {
            <button type="button" class="btn ghost small" (click)="closeNav(); auth.signIn()">Sign in with Discord</button>
          }
        }
      </nav>
    </header>
  `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    :host {
      display: block;
      position: sticky;
      top: 0;
      z-index: 1000;
    }

    .wrap {
      max-width: 1140px;
      margin: 0 auto;
      padding: 0 24px;
    }

    /* ---------- ticker ---------- */
    .ticker {
      background: var(--vesa-void);
      border-bottom: 1px solid var(--vesa-line);
      font-family: var(--font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      color: var(--vesa-faint);
      text-transform: uppercase;
    }
    .ticker-row {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding-top: 7px;
      padding-bottom: 7px;
      white-space: nowrap;
      overflow: hidden;
    }
    .ticker b {
      color: var(--vesa-dim);
      font-weight: 400;
    }
    .ticker .live {
      color: var(--vesa-red);
    }
    .ticker .live.open {
      color: #34d399;
    }

    /* ---------- bar ---------- */
    .bar {
      position: relative;
      background: rgba(4, 4, 10, 0.86);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--vesa-line);
    }
    .bar-row {
      display: flex;
      align-items: center;
      gap: 28px;
      height: 60px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      flex-shrink: 0;
    }
    .brand-logo {
      width: 34px;
      height: 34px;
      object-fit: contain;
    }
    .brand-mark {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 24px;
      letter-spacing: 0.22em;
      color: var(--vesa-text);
      line-height: 1;
    }
    .brand-mark em {
      font-style: normal;
      color: var(--vesa-red);
    }
    .brand-sub {
      font-family: var(--font-mono);
      font-size: 9px;
      letter-spacing: 0.2em;
      color: var(--vesa-faint);
      text-transform: uppercase;
      align-self: flex-end;
      padding-bottom: 2px;
    }

    .links {
      display: flex;
      gap: 4px;
      margin-left: auto;
    }
    .links a {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--vesa-dim);
      text-decoration: none;
      padding: 6px 12px;
      border-radius: 4px;
      transition: color 0.15s, background 0.15s;
    }
    .links a:hover,
    .links a:focus-visible {
      color: var(--vesa-text);
      background: var(--vesa-raised);
    }
    .links a.active {
      color: var(--vesa-text);
      box-shadow: inset 0 -2px 0 var(--vesa-red);
      border-radius: 4px 4px 0 0;
    }

    .register {
      flex-shrink: 0;
    }

    /* ---------- account ---------- */
    .sign-in { flex-shrink: 0; margin-left: -16px; }
    .account { position: relative; flex-shrink: 0; margin-left: -12px; }
    .avatar-btn {
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
      border-radius: 50%;
    }
    .avatar-btn:focus-visible { outline: 2px solid var(--vesa-cyan); outline-offset: 2px; }
    .avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      overflow: hidden;
      background: var(--vesa-raised);
      border: 1px solid var(--vesa-line-strong);
      color: var(--vesa-text);
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.04em;
      flex-shrink: 0;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; }
    .avatar-btn:hover .avatar, .avatar-btn[aria-expanded="true"] .avatar { border-color: var(--vesa-red); }
    .account-menu {
      position: absolute;
      right: 0;
      top: calc(100% + 10px);
      min-width: 220px;
      background: var(--vesa-panel);
      border: 1px solid var(--vesa-line-strong);
      border-radius: 6px;
      padding: 6px;
      display: flex;
      flex-direction: column;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
    }
    .account-who {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 10px 10px 12px;
      border-bottom: 1px solid var(--vesa-line);
      margin-bottom: 4px;
    }
    .account-name { color: var(--vesa-text); font-size: 14px; }
    .account-sub {
      font-family: var(--font-mono);
      font-size: 10px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vesa-faint);
    }
    .account-menu a, .account-menu button {
      background: none;
      border: none;
      text-align: left;
      font: inherit;
      font-size: 13px;
      color: var(--vesa-dim);
      text-decoration: none;
      padding: 9px 10px;
      border-radius: 4px;
      cursor: pointer;
    }
    .account-menu a:hover, .account-menu a:focus-visible,
    .account-menu button:hover, .account-menu button:focus-visible {
      background: var(--vesa-raised);
      color: var(--vesa-text);
    }

    /* ---------- mobile ---------- */
    .mobile-toggle {
      display: none;
      flex-direction: column;
      gap: 5px;
      background: none;
      border: none;
      cursor: pointer;
      padding: 8px;
      margin-left: auto;
    }
    .hamburger {
      width: 22px;
      height: 2px;
      background: var(--vesa-text);
      border-radius: 1px;
      transition: transform 0.25s ease, opacity 0.25s ease;
    }
    .mobile-toggle[aria-expanded="true"] .hamburger:nth-child(1) {
      transform: rotate(45deg) translate(5px, 5px);
    }
    .mobile-toggle[aria-expanded="true"] .hamburger:nth-child(2) {
      opacity: 0;
    }
    .mobile-toggle[aria-expanded="true"] .hamburger:nth-child(3) {
      transform: rotate(-45deg) translate(5px, -5px);
    }

    .mobile-menu {
      display: none;
    }

    @media (max-width: 768px) {
      .links,
      .register,
      .sign-in,
      .account {
        display: none;
      }
      /* Room for one side only: the signup status matters more than the name. */
      .ticker-left {
        display: none;
      }
      .ticker-row {
        justify-content: center;
      }
      .mobile-toggle {
        display: flex;
      }

      .mobile-menu {
        display: flex;
        flex-direction: column;
        gap: 2px;
        position: absolute;
        top: 100%;
        left: 0;
        right: 0;
        padding: 12px 16px 16px;
        background: rgba(4, 4, 10, 0.97);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-bottom: 1px solid var(--vesa-line);
        transform: translateY(-8px);
        opacity: 0;
        visibility: hidden;
        transition: transform 0.22s ease, opacity 0.22s ease, visibility 0.22s;
      }
      .mobile-menu.open {
        transform: translateY(0);
        opacity: 1;
        visibility: visible;
      }
      .mobile-menu a:not(.btn) {
        font-family: var(--font-mono);
        font-size: 13px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--vesa-dim);
        text-decoration: none;
        padding: 12px 10px;
        border-bottom: 1px solid var(--vesa-line);
      }
      .mobile-menu a:not(.btn):hover,
      .mobile-menu a.active {
        color: var(--vesa-text);
      }
      .mobile-menu a.active {
        box-shadow: inset 2px 0 0 var(--vesa-red);
      }
      .mobile-menu .btn {
        margin-top: 12px;
      }
      .mobile-account {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px 10px 0;
        color: var(--vesa-text);
        font-size: 14px;
      }
    }
  `]
})
export class HeaderComponent {
  protected readonly auth = inject(AuthService);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Shows "My application" while the player's team has applied to the current season. */
  protected readonly currentApplication = inject(CurrentApplicationService);

  constructor() {
    inject(LeagueApplicationService)
      .openSignup()
      .subscribe({ next: (open) => this.signupsOpen.set(open !== null), error: () => this.signupsOpen.set(null) });
  }
  protected readonly environment = environment;
  protected readonly initialsOf = initials;
  isAccountMenuOpen = false;
  private readonly leagueSeasons = inject(LeagueSeasonService);
  /**
   * Whether a season is taking signups right now, from the same check the
   * signup page uses (GET /api/league-signup). Null until known, or if that fails.
   */
  protected readonly signupsOpen = signal<boolean | null>(null);
  /** Season names and dates come from Nhost; without them the ticker only names the season. */
  protected readonly ticker = computed<{ text: string; value: string }>(() => {
    const seasons = this.leagueSeasons.seasons();
    const current = (seasons?.current?.name ?? `Season ${CURRENT_SEASON}`).toUpperCase();
    const open = this.signupsOpen();
    if (open) return { text: `${current} SIGNUPS OPEN`, value: 'NOW' };
    if (open === false && seasons?.next) {
      return {
        text: `${seasons.next.name.toUpperCase()} SIGNUPS OPEN`,
        value: formatTickerDate(new Date(seasons.next.signupStartDate)),
      };
    }
    if (open === false && seasons?.current) return { text: `${current} SIGNUPS`, value: 'CLOSED' };
    return { text: current, value: '' };
  });
  isNavOpen = false;

  toggleNav() {
    this.isNavOpen = !this.isNavOpen;
  }

  closeNav() {
    this.isNavOpen = false;
  }

  toggleAccountMenu() {
    this.isAccountMenuOpen = !this.isAccountMenuOpen;
  }

  closeAccountMenu() {
    this.isAccountMenuOpen = false;
  }

  signOut() {
    this.auth.signOut();
    this.closeAccountMenu();
    this.closeNav();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.isAccountMenuOpen && !this.host.nativeElement.querySelector('.account')?.contains(event.target as Node)) {
      this.closeAccountMenu();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.closeAccountMenu();
  }
}
