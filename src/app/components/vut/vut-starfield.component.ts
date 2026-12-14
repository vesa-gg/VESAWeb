import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { VutAward, VutTier } from '../../services/vut/vut-rating';

/** How lively a card's sky is. Each tier steps up density, brightness and reach. */
interface FieldStyle {
  /** Stars per 100,000 px² of card. */
  density: number;
  colors: string[];
  /** Resting brightness and how far it swings when twinkling. */
  base: number;
  twinkle: number;
  /** Extra brightness at the cursor, and how far (px) the cursor's light reaches. */
  hoverBoost: number;
  reach: number;
  /** Share of stars that throw a four-point glint when bright. */
  glint: number;
  /** Parallax shift (px) of the nearest stars when the cursor moves. */
  drift: number;
  /** Occasional shooting stars while hovered. */
  shooting: boolean;
  nebula: string;
}

const NEUTRAL: FieldStyle = {
  density: 34, colors: ['#f2f2f7', '#9a9aad'], base: 0.2, twinkle: 0.16, hoverBoost: 0.45,
  reach: 90, glint: 0, drift: 3, shooting: false, nebula: 'rgba(154, 154, 173, 0.10)',
};

const TIER_FIELDS: Record<VutTier, FieldStyle> = {
  bronze: {
    density: 40, colors: ['#f2f2f7', '#e0a27a', '#c07a4a'], base: 0.22, twinkle: 0.18, hoverBoost: 0.55,
    reach: 95, glint: 0.02, drift: 4, shooting: false, nebula: 'rgba(192, 122, 74, 0.16)',
  },
  silver: {
    density: 56, colors: ['#f2f2f7', '#c9d0dc', '#3d9bff'], base: 0.26, twinkle: 0.22, hoverBoost: 0.7,
    reach: 115, glint: 0.05, drift: 6, shooting: false, nebula: 'rgba(61, 155, 255, 0.14)',
  },
  gold: {
    density: 76, colors: ['#f2f2f7', '#f0c35a', '#ffe7a3'], base: 0.3, twinkle: 0.28, hoverBoost: 0.95,
    reach: 135, glint: 0.09, drift: 8, shooting: false, nebula: 'rgba(240, 195, 90, 0.17)',
  },
  elite: {
    density: 104, colors: ['#f2f2f7', '#00d4ff', '#8a6bff', '#e6f9ff'], base: 0.34, twinkle: 0.32, hoverBoost: 1.25,
    reach: 165, glint: 0.14, drift: 11, shooting: true, nebula: 'rgba(138, 107, 255, 0.24)',
  },
};

/** Specials ride on Elite's sky in their own colours. */
const SPECIAL_COLORS: Record<VutAward, { colors: string[]; nebula: string }> = {
  mvp: { colors: ['#f2f2f7', '#ff2c5c', '#ff9fb5'], nebula: 'rgba(255, 44, 92, 0.22)' },
  champion: { colors: ['#f2f2f7', '#f5a623', '#fff1c9'], nebula: 'rgba(245, 166, 35, 0.22)' },
  'top-fragger': { colors: ['#f2f2f7', '#ff7a3d', '#ffd2bd'], nebula: 'rgba(255, 122, 61, 0.22)' },
  'most-improved': { colors: ['#f2f2f7', '#10b981', '#b7f5df'], nebula: 'rgba(16, 185, 129, 0.22)' },
};

interface Star {
  x: number;
  y: number;
  r: number;
  /** 0 = far, 1 = near: near stars drift more and glow more. */
  z: number;
  phase: number;
  speed: number;
  color: string;
  glint: boolean;
}

interface Meteor { x: number; y: number; vx: number; vy: number; life: number }

/**
 * A card's reactive night sky, in the home hero's style. Draws once and
 * sits still; while the cursor is over the card (or `boost` is set) it
 * animates: stars near the cursor brighten, swell and glint, the field
 * drifts with the cursor, and Elite/Special cards throw shooting stars.
 * Also sets --mx/--my on its parent for a CSS glare.
 *
 * Runs outside Angular's zone; the loop stops when idle, and reduced
 * motion gets one static frame.
 */
@Component({
  selector: 'app-vut-starfield',
  standalone: true,
  template: `<canvas #canvas aria-hidden="true"></canvas>`,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host { position: absolute; inset: 0; display: block; pointer-events: none; }
    canvas { width: 100%; height: 100%; display: block; }
  `],
})
export class VutStarfieldComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() tier: VutTier | 'neutral' = 'neutral';
  @Input() special: VutAward | null = null;
  /** 0..1: animate as if hovered (pack reveals). */
  @Input() boost = 0;

  @ViewChild('canvas', { static: true }) private canvasRef!: ElementRef<HTMLCanvasElement>;

  private stars: Star[] = [];
  private meteors: Meteor[] = [];
  private width = 0;
  private height = 0;
  private dpr = 1;
  private pointer = { x: -9999, y: -9999, inside: false };
  /** Eased 0..1 hover level. */
  private level = 0;
  private rafId = 0;
  private lastMeteor = 0;
  private reducedMotion = false;
  private resizeObserver?: ResizeObserver;
  private host: HTMLElement | null = null;
  private seed = Math.random() * 1e9;

  constructor(private el: ElementRef<HTMLElement>, private zone: NgZone) {}

  private get style(): FieldStyle {
    if (this.tier === 'neutral') return NEUTRAL;
    if (this.special) return { ...TIER_FIELDS.elite, ...SPECIAL_COLORS[this.special] };
    return TIER_FIELDS[this.tier];
  }

  ngAfterViewInit(): void {
    this.reducedMotion = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.host = this.el.nativeElement.parentElement;
    this.zone.runOutsideAngular(() => {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.el.nativeElement);
      this.host?.addEventListener('pointermove', this.onMove);
      this.host?.addEventListener('pointerleave', this.onLeave);
    });
    this.resize();
  }

  ngOnChanges(): void {
    if (!this.width) return;
    this.seedStars();
    this.wake();
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.host?.removeEventListener('pointermove', this.onMove);
    this.host?.removeEventListener('pointerleave', this.onLeave);
  }

  private readonly onMove = (e: PointerEvent) => {
    const rect = this.el.nativeElement.getBoundingClientRect();
    this.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top, inside: true };
    this.host?.style.setProperty('--mx', `${(this.pointer.x / rect.width) * 100}%`);
    this.host?.style.setProperty('--my', `${(this.pointer.y / rect.height) * 100}%`);
    this.wake();
  };

  private readonly onLeave = () => {
    this.pointer.inside = false;
    this.wake();
  };

  private resize(): void {
    const canvas = this.canvasRef.nativeElement;
    const rect = this.el.nativeElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    this.width = rect.width;
    this.height = rect.height;
    canvas.width = Math.round(rect.width * this.dpr);
    canvas.height = Math.round(rect.height * this.dpr);
    this.seedStars();
    this.draw(performance.now());
  }

  /** Seeded so a card keeps the same sky between redraws. */
  private seedStars(): void {
    const s = this.style;
    let a = this.seed >>> 0;
    const rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const count = Math.round((this.width * this.height / 100000) * s.density);
    this.stars = Array.from({ length: count }, () => {
      const z = rand() ** 2;
      return {
        x: rand() * this.width,
        y: rand() * this.height,
        r: 0.35 + z * 1.15 + rand() * 0.25,
        z,
        phase: rand() * Math.PI * 2,
        speed: 0.5 + rand() * 1.4,
        color: s.colors[Math.floor(rand() * s.colors.length)],
        glint: rand() < s.glint * (0.5 + z),
      };
    });
  }

  /** Start the loop if it isn't running. */
  private wake(): void {
    if (this.reducedMotion) {
      this.level = this.boost;
      this.draw(0);
      return;
    }
    if (!this.rafId) this.rafId = requestAnimationFrame(t => this.loop(t));
  }

  private loop(t: number): void {
    const target = Math.max(this.boost, this.pointer.inside ? 1 : 0);
    this.level += (target - this.level) * 0.08;
    this.draw(t);
    // Keep going while hovered, boosted, easing out, or a meteor is in flight.
    if (target > 0 || this.level > 0.01 || this.meteors.length) {
      this.rafId = requestAnimationFrame(next => this.loop(next));
    } else {
      this.level = 0;
      this.rafId = 0;
      this.draw(t);
    }
  }

  private draw(t: number): void {
    const ctx = this.canvasRef.nativeElement.getContext('2d');
    if (!ctx || !this.width) return;
    const s = this.style;
    const lvl = this.level;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Soft nebula that leans toward the cursor as it warms up.
    const nx = this.pointer.inside ? this.pointer.x : this.width * 0.5;
    const ny = this.pointer.inside ? this.pointer.y : this.height * 0.75;
    const neb = ctx.createRadialGradient(nx, ny, 0, nx, ny, this.width * (0.7 + 0.25 * lvl));
    neb.addColorStop(0, s.nebula);
    neb.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.55 + 0.45 * lvl;
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, this.width, this.height);

    const cx = this.width / 2;
    const cy = this.height / 2;
    const px = this.pointer.inside ? (this.pointer.x - cx) / cx : 0;
    const py = this.pointer.inside ? (this.pointer.y - cy) / cy : 0;
    const time = t * 0.001;

    for (const star of this.stars) {
      const x = star.x - px * s.drift * star.z * lvl;
      const y = star.y - py * s.drift * star.z * lvl;
      const d = this.pointer.inside ? Math.hypot(x - this.pointer.x, y - this.pointer.y) : Infinity;
      const near = Math.max(0, 1 - d / s.reach) ** 1.6 * lvl;
      const swing = Math.sin(star.phase + time * star.speed * (1 + 2.5 * near + 0.6 * lvl));
      const alpha = Math.min(1, s.base + s.twinkle * swing + near * s.hoverBoost + 0.12 * lvl * star.z);
      if (alpha <= 0.02) continue;
      const r = star.r * (1 + 0.9 * near);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = star.color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();

      if (star.glint && alpha > 0.55) {
        const len = r * (3 + 7 * near + 2 * Math.max(0, swing));
        ctx.globalAlpha = (alpha - 0.5) * 1.4;
        ctx.strokeStyle = star.color;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - len, y); ctx.lineTo(x + len, y);
        ctx.moveTo(x, y - len); ctx.lineTo(x, y + len);
        ctx.stroke();
      }
    }

    if (s.shooting) this.drawMeteors(ctx, t, s);
    ctx.globalAlpha = 1;
  }

  private drawMeteors(ctx: CanvasRenderingContext2D, t: number, s: FieldStyle): void {
    if (this.level > 0.6 && t - this.lastMeteor > 1600 + Math.random() * 1400) {
      this.lastMeteor = t;
      const fromLeft = Math.random() < 0.5;
      this.meteors.push({
        x: fromLeft ? -10 : this.width + 10,
        y: Math.random() * this.height * 0.45,
        vx: (fromLeft ? 1 : -1) * (3.2 + Math.random() * 2),
        vy: 1.4 + Math.random() * 1.2,
        life: 1,
      });
    }
    this.meteors = this.meteors.filter(m => m.life > 0 && m.y < this.height + 20);
    for (const m of this.meteors) {
      m.x += m.vx;
      m.y += m.vy;
      m.life -= 0.012;
      const grad = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 14, m.y - m.vy * 14);
      grad.addColorStop(0, s.colors[1] ?? '#ffffff');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = Math.max(0, m.life);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x - m.vx * 14, m.y - m.vy * 14);
      ctx.stroke();
    }
  }
}
