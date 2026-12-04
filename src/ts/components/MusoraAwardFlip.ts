import { Component, ComponentConfig } from './Component';
import { DOM } from '../DOM';
import { buildCelebrationSparks, IMusoraCelebrationSparksHandles } from './MusoraRingCelebration';
import { getAwardSparkColors } from './AwardSparkColors';
import { playGoalCelebrationChime, playWhooshForSweep } from './SoundEffects';

/**
 * Configuration interface for the {@link MusoraAwardFlip}.
 *
 * @category Configs
 */
export interface MusoraAwardFlipConfig extends ComponentConfig {
  /**
   * Reference box size, in px, used only to scale the landing spark burst's travel distance
   * (Figma's sparks are authored against a 136px box — see `MusoraRingCelebration.ts`). The
   * element's actual rendered size still comes from CSS (`_musorastandardendscreen.scss`'s
   * responsive `.award` sizing), not this value. Default: 136.
   */
  size?: number;
}

/** Image URLs (and brand) for one {@link MusoraAwardFlip.setAward} call. */
export interface IMusoraAwardFlipImages {
  /** The earned artwork — always required; shown statically if `unearned`/`back` are missing. */
  front: string;
  /** "Unearned"/locked face. Flip is skipped (front shows immediately) if this or `back` is missing. */
  unearned?: string;
  /** "Back" face — the brief mid-flip face. Flip is skipped (front shows immediately) if this or `unearned` is missing. */
  back?: string;
  /** Brand logo layered on the front/unearned faces — only meaningful over blank *template* art
   * (`AwardImage.tsx` composites the same way). Omit when `front` is already a final image. */
  logo?: string;
  /** Brand the award belongs to — picks the spark burst's colors and the logo's CSS sizing. */
  brand?: string;
}

declare const window: {
  setTimeout: (callback: () => void, ms: number) => number;
  clearTimeout: (handle: number) => void;
};

// Figma: Custom-Goals-On-The-End-Screens, node 10601:225 "Award (spin)". Tweak any of these to
// retime the flip; nothing else in this file hardcodes a duration.

// Phase 1: the locked ("unearned") face collapses away.
export const AWARD_FLIP_UNEARNED_EXIT_MS = 400;
// Phase 2: the "back" face bulges in and back out — a brief peek, not a face that holds.
export const AWARD_FLIP_BACK_PEEK_MS = 330;
// Phase 3: the earned ("front") face expands in.
export const AWARD_FLIP_FRONT_ENTER_MS = 400;
// Phase 4: pop-scale once the front face has fully landed.
export const AWARD_FLIP_LANDING_POP_DURATION_MS = 440;
// Pop-scale starts this long before phase 3 actually finishes, so the two overlap slightly.
export const AWARD_FLIP_LANDING_POP_OVERLAP_MS = 100;

/**
 * Plays the "locked -> back -> unearned" award-reveal flip (Figma: Custom-Goals-On-The-End-Screens,
 * node 10601:225). Three faces — unearned, back, front — stacked in the same box and swapped via a
 * 2D card-flip (scaleX squash), the same technique as {@link MusoraEndScreenProgressRings}'s ring
 * flip, generalized to three faces instead of two.
 *
 * Reuses the existing `award` CSS class as its root so it drops into
 * `MusoraAwardEndScreenItem`'s layout with no sizing changes — see `_musorastandardendscreen.scss`.
 *
 * On landing, bursts the same sparks {@link MusoraDailyProgressRing}/{@link MusoraWeeklyProgressRing}
 * use on goal-reached (see `MusoraRingCelebration.ts`), colored by the award's brand instead of the
 * rings' fixed gold (see `AwardSparkColors.ts`).
 *
 * @category Containers
 */
export class MusoraAwardFlip extends Component<MusoraAwardFlipConfig> {
  private readonly size: number;
  private unearnedFaceElement: HTMLElement | null = null;
  private backFaceElement: HTMLElement | null = null;
  private frontFaceElement: HTMLElement | null = null;
  private frontFacePopElement: HTMLElement | null = null;
  private unearnedImgElement: HTMLImageElement | null = null;
  private backImgElement: HTMLImageElement | null = null;
  private frontImgElement: HTMLImageElement | null = null;
  private frontLogoElement: HTMLImageElement | null = null;
  private unearnedLogoElement: HTMLImageElement | null = null;
  private rootElement: HTMLElement | null = null;
  private sparks: IMusoraCelebrationSparksHandles | null = null;
  private sequenceTimers: number[] = [];
  private flipCapable = false;

  constructor(config: MusoraAwardFlipConfig = {}) {
    super(config);

    this.config = this.mergeConfig(
      config,
      {
        cssClass: 'award',
        size: 136,
      } as MusoraAwardFlipConfig,
      this.config,
    );
    this.size = this.config.size;
  }

  protected toDomElement(): DOM {
    const element = super.toDomElement();

    const rootStyle = element.get(0)?.style;
    rootStyle?.setProperty('--award-flip-unearned-exit-duration', `${AWARD_FLIP_UNEARNED_EXIT_MS}ms`);
    rootStyle?.setProperty('--award-flip-back-peek-duration', `${AWARD_FLIP_BACK_PEEK_MS}ms`);
    rootStyle?.setProperty('--award-flip-front-enter-duration', `${AWARD_FLIP_FRONT_ENTER_MS}ms`);
    rootStyle?.setProperty('--award-flip-landing-pop-duration', `${AWARD_FLIP_LANDING_POP_DURATION_MS}ms`);

    const unearnedFace = new DOM('div', { class: this.prefixCss('award-flip-face') }).addClass(
      this.prefixCss('award-flip-face-unearned'),
    );
    const backFace = new DOM('div', { class: this.prefixCss('award-flip-face') }).addClass(
      this.prefixCss('award-flip-face-back'),
    );
    const frontFace = new DOM('div', { class: this.prefixCss('award-flip-face') }).addClass(
      this.prefixCss('award-flip-face-front'),
    );
    // Carries the artwork + landing-pop scale — see SCSS's `award-flip-face-pop` comment for why.
    const frontFacePop = new DOM('div', { class: this.prefixCss('award-flip-face-pop') });
    frontFace.append(frontFacePop);

    // Real <img> elements, not a CSS `background-image` — this WebView doesn't reliably rasterize
    // a remote SVG referenced that way, even though the same SVG renders fine via <img>.
    const unearnedImg = new DOM('img', { class: this.prefixCss('award-flip-face-img') });
    const backImg = new DOM('img', { class: this.prefixCss('award-flip-face-img') });
    const frontImg = new DOM('img', { class: this.prefixCss('award-flip-face-img') });
    unearnedFace.append(unearnedImg);
    backFace.append(backImg);
    frontFacePop.append(frontImg);

    // Brand-logo overlay drawn on top of the template art — matches AwardImage.tsx's
    // template+logo compositing. Hidden via `award-flip-logo-hidden` until setAward() has one.
    const frontLogo = new DOM('img', { class: this.prefixCss('award-flip-logo') }).addClass(
      this.prefixCss('award-flip-logo-hidden'),
    );
    frontFacePop.append(frontLogo);
    // Unearned face's logo: flat-color silhouette via a CSS `filter` (see `.award-flip-logo-unearned`
    // in the SCSS), not a mask-image — same WebView SVG unreliability as above.
    const unearnedLogo = new DOM('img', { class: this.prefixCss('award-flip-logo') })
      .addClass(this.prefixCss('award-flip-logo-unearned'))
      .addClass(this.prefixCss('award-flip-logo-hidden'));
    unearnedFace.append(unearnedLogo);

    element.append(unearnedFace);
    element.append(backFace);
    element.append(frontFace);

    this.unearnedFaceElement = unearnedFace.get(0) ?? null;
    this.backFaceElement = backFace.get(0) ?? null;
    this.frontFaceElement = frontFace.get(0) ?? null;
    this.frontFacePopElement = frontFacePop.get(0) ?? null;
    this.frontLogoElement = (frontLogo.get(0) as unknown as HTMLImageElement) ?? null;
    this.unearnedLogoElement = (unearnedLogo.get(0) as unknown as HTMLImageElement) ?? null;
    this.unearnedImgElement = (unearnedImg.get(0) as unknown as HTMLImageElement) ?? null;
    this.backImgElement = (backImg.get(0) as unknown as HTMLImageElement) ?? null;
    this.frontImgElement = (frontImg.get(0) as unknown as HTMLImageElement) ?? null;
    this.rootElement = element.get(0) ?? null;

    return element;
  }

  /**
   * Sets the award artwork and lands on the resting baseline: the locked face if `unearned` and
   * `back` are both present (ready for a later {@link playFlip}), or the earned face directly if
   * either is missing — matching the old static (non-flip) behavior for that case.
   */
  setAward(images: IMusoraAwardFlipImages): void {
    // Forces toDomElement() to run if a caller hasn't called getDomElement() yet — otherwise every
    // face/logo element below is still null, and setImgSrc()/setLogo() silently no-op.
    this.getDomElement();

    this.clearSequenceTimers();
    this.resetFlipState();
    this.rebuildSparks(images.brand);

    this.flipCapable = !!images.unearned && !!images.back;
    console.log('[AwardFlip] setAward', { images, flipCapable: this.flipCapable });

    this.setImgSrc('front', this.frontImgElement, images.front);
    this.setLogo(this.frontLogoElement, images.logo, images.brand);

    if (!this.flipCapable) {
      // No locked/back art to flip through — show the earned face immediately, same as the
      // pre-flip static `background-image` rendering.
      this.frontFaceElement?.classList.add(this.prefixCss('award-flip-face-visible'));
      return;
    }

    this.setImgSrc('unearned', this.unearnedImgElement, images.unearned);
    this.setImgSrc('back', this.backImgElement, images.back);
    this.setLogo(this.unearnedLogoElement, images.logo, images.brand, 'award-flip-logo-unearned');
    this.unearnedFaceElement?.classList.add(this.prefixCss('award-flip-face-visible'));
  }

  // `extraClass` is the unearned face's flat-color-silhouette variant (`award-flip-logo-unearned`);
  // the front face passes none, showing the logo's real colors.
  private setLogo(
    logo: HTMLImageElement | null,
    url: string | undefined,
    brand: string | undefined,
    extraClass?: string,
  ): void {
    if (!logo) {
      return;
    }
    const hiddenClass = this.prefixCss('award-flip-logo-hidden');
    logo.className = [this.prefixCss('award-flip-logo'), extraClass && this.prefixCss(extraClass)]
      .filter(Boolean)
      .join(' ');
    if (brand) {
      logo.classList.add(this.prefixCss(`award-flip-logo-${brand}`));
    }
    if (!url) {
      logo.classList.add(hiddenClass);
      logo.removeAttribute('src');
      return;
    }
    logo.classList.remove(hiddenClass);
    logo.src = url;
  }

  // Logs load/error on the real <img> so a bad URL surfaces here instead of failing silently.
  private setImgSrc(label: string, img: HTMLImageElement | null, url: string | undefined): void {
    if (!img) {
      return;
    }
    if (!url) {
      console.log(`[AwardFlip] ${label} image: no URL provided`);
      img.removeAttribute('src');
      return;
    }
    img.onload = () => console.log(`[AwardFlip] ${label} image loaded OK`, url);
    img.onerror = () => console.log(`[AwardFlip] ${label} image FAILED to load`, url);
    img.src = url;
  }

  // Sparks bake their color into static per-dot CSS custom properties at build time (see
  // MusoraRingCelebration's buildCelebrationSparks), so a brand change needs a fresh build, not a
  // re-color — rebuilt on every setAward() rather than once in toDomElement(), where the brand
  // isn't known yet.
  private rebuildSparks(brand: string | undefined): void {
    const existing = this.rootElement?.querySelector(`.${this.prefixCss('celebration-sparks')}`);
    existing?.remove();
    if (this.rootElement) {
      this.sparks = buildCelebrationSparks(
        this.rootElement,
        cls => this.prefixCss(cls),
        this.size,
        getAwardSparkColors(brand),
      );
    }
  }

  /** Plays the flip; no-op (`onLanded` fires immediately) if the last {@link setAward} lacked
   * `unearned`/`back` — the front face is already showing statically. */
  playFlip(onLanded?: () => void): void {
    if (!this.flipCapable) {
      onLanded?.();
      return;
    }
    this.clearSequenceTimers();

    const visibleClass = this.prefixCss('award-flip-face-visible');
    const exitingClass = this.prefixCss('award-flip-face-exiting');
    const peekingClass = this.prefixCss('award-flip-face-peeking');
    const enteringClass = this.prefixCss('award-flip-face-entering');
    const landedClass = this.prefixCss('award-flip-landed');

    // Phase 1: unearned collapses away.
    this.unearnedFaceElement?.classList.add(exitingClass);

    // Phase 2: back bulges in and back out. Whoosh starts here (edge-on to the viewer), spanning
    // back-peek through front-enter, not the landing pop (which gets its own chime + sparkle below).
    this.schedule(AWARD_FLIP_UNEARNED_EXIT_MS, () => {
      this.unearnedFaceElement?.classList.remove(visibleClass, exitingClass);
      this.backFaceElement?.classList.add(visibleClass, peekingClass);
      playWhooshForSweep(AWARD_FLIP_BACK_PEEK_MS + AWARD_FLIP_FRONT_ENTER_MS);
    });

    // Phase 3: front expands in.
    this.schedule(AWARD_FLIP_UNEARNED_EXIT_MS + AWARD_FLIP_BACK_PEEK_MS, () => {
      this.backFaceElement?.classList.remove(visibleClass, peekingClass);
      this.frontFaceElement?.classList.add(visibleClass, enteringClass);
    });

    // Phase 4: landing pop + spark burst (see AWARD_FLIP_LANDING_POP_OVERLAP_MS for the overlap).
    const landingPopDelayMs =
      AWARD_FLIP_UNEARNED_EXIT_MS +
      AWARD_FLIP_BACK_PEEK_MS +
      AWARD_FLIP_FRONT_ENTER_MS -
      AWARD_FLIP_LANDING_POP_OVERLAP_MS;
    this.schedule(landingPopDelayMs, () => {
      this.frontFaceElement?.classList.remove(enteringClass);
      this.rootElement?.classList.add(landedClass);
      this.sparks?.play();
      playGoalCelebrationChime();
    });

    if (onLanded) {
      this.schedule(landingPopDelayMs + AWARD_FLIP_LANDING_POP_DURATION_MS, onLanded);
    }
  }

  private resetFlipState(): void {
    const visibleClass = this.prefixCss('award-flip-face-visible');
    [this.unearnedFaceElement, this.backFaceElement, this.frontFaceElement].forEach(el => {
      el?.classList.remove(
        visibleClass,
        this.prefixCss('award-flip-face-exiting'),
        this.prefixCss('award-flip-face-peeking'),
        this.prefixCss('award-flip-face-entering'),
      );
    });
    this.rootElement?.classList.remove(this.prefixCss('award-flip-landed'));
  }

  private schedule(delayMs: number, callback: () => void): void {
    this.sequenceTimers.push(window.setTimeout(callback, delayMs));
  }

  private clearSequenceTimers(): void {
    this.sequenceTimers.forEach(timer => window.clearTimeout(timer));
    this.sequenceTimers = [];
  }

  release(): void {
    this.clearSequenceTimers();
    super.release();
  }
}
