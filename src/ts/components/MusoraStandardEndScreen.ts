import { ContainerConfig, Container } from './Container';
import { Component, ComponentConfig } from './Component';
import { DOM } from '../DOM';
import { UIInstanceManager } from '../UIManager';
import { HugeReplayButton } from './buttons/HugeReplayButton';
import { RecommendationConfig } from '../UIConfig';
import { PlayerAPI } from 'bitmovin-player';
import { onEndScreenMessage } from '../utils/MusoraEndScreenMessages';
import { MusoraAwardFlip } from './MusoraAwardFlip';
import { IMusoraEndScreenProgressRingsSequence, MusoraEndScreenProgressRings } from './MusoraEndScreenProgressRings';
import { MusoraDailyProgressRing } from './MusoraDailyProgressRing';
import { setAnimationSoundsEnabled, setAnimationVolume, stopAllSoundEffects } from './SoundEffects';

// RN Settings > Video Player Settings > Animations toggle — see the playRingIntro guard below.
let animationsEnabled = true;

function setAnimationsEnabled(enabled: boolean): void {
  animationsEnabled = enabled;
}

/**
 * Overlays the player and displays recommended videos for Musora standard end screen.
 *
 * @category Containers
 */

// Smallest settled, post-animation ring/award size (136 * 0.72). The up-next slot grows from here
// up to UP_NEXT_RING_SLOT_MAX_SIZE along with the full-screen reveal (see measureRingSizing).
const UP_NEXT_RING_SLOT_SIZE = 98;
const UP_NEXT_RING_SLOT_MAX_SIZE = 136;

// Largest the full-screen reveal grows to on big players; it's authored at RING_INTRO_SIZE and
// scaled, so nothing is re-laid-out.
const RING_INTRO_MAX_SIZE = 200;

// Authored, pre-animation ring size (136 * 0.72 = 98, UP_NEXT_RING_SLOT_SIZE above).
const RING_INTRO_SIZE = 136;

// Mirrors MusoraAwardEndScreenItem's own award-flip delay below — lets the entry transition settle
// first.
const RING_INTRO_START_DELAY_MS = 400;

// Matches the end screen's hidden-animated($animation-duration * 2) fade-in in the SCSS.
const END_SCREEN_FADE_IN_MS = 600;

// Duration of the ring's scale+translate settle and the simultaneous content fade-in. The source
// motion data didn't capture this leg's easing, so it reuses the flip's.
const RING_INTRO_SETTLE_DURATION_MS = 480;

// Gap between the header row and the ring reveal (header bottom y=40, content top y=64). Matches
// the $musora-space-24 token.
const RING_INTRO_TOP_GAP_PX = 24;

// Slot size as a fraction of the reveal's on-screen size, and the reveal's scale bounds. The floor
// is the slot's own ratio so the reveal never ends up smaller than the slot it settles into; a
// higher floor overflows short players (narrow phones).
const RING_SLOT_RATIO = UP_NEXT_RING_SLOT_SIZE / RING_INTRO_SIZE;
const RING_INTRO_MIN_SCALE = RING_SLOT_RATIO;
const RING_INTRO_MAX_SCALE = RING_INTRO_MAX_SIZE / RING_INTRO_SIZE;

// Fallback for a caller setting only one of dailyProgress/weeklyProgress (MusoraApp always sends
// both). All-zero, not a fabricated goal — absent progress means nothing to show.
const FALLBACK_RING_PROGRESS: RingProgress = { from: 0, to: 0, goal: 0 };
const FALLBACK_WEEKLY_TOTAL_SEGMENTS = 0;

declare const window: {
  bitmovin?: {
    customMessageHandler?: {
      on: (event: string, callback: (data?: string) => void) => void;
      sendSynchronous: (message: string, payload?: string) => string;
      sendAsynchronous: (message: string, payload?: string) => void;
    };
  };
};

export class MusoraStandardEndScreen extends Container<ContainerConfig> {
  private replayButton: HugeReplayButton;

  constructor(config: ContainerConfig = {}) {
    super(config);

    this.replayButton = new HugeReplayButton();

    this.config = this.mergeConfig(
      config,
      {
        cssClass: 'ui-musora-standard-end-screen',
        hidden: true,
        components: [this.replayButton],
      },
      this.config,
    );
  }

  /** Stops any in-flight ring/award animation and its sounds. */
  cancelAnimations(): void {
    this.getComponents().forEach(component => {
      if (component instanceof MusoraStandardEndScreenItem) {
        component.cancelAnimations();
      }
    });
    stopAllSoundEffects();
  }

  // Hiding by any route (app message, close button) must also stop the animation: its timers run
  // independently of visibility, so otherwise the sounds keep playing for a screen that's gone.
  hide(): void {
    this.cancelAnimations();
    super.hide();
  }

  configure(player: PlayerAPI, uimanager: UIInstanceManager): void {
    super.configure(player, uimanager);
    const PlayerEvent = player.exports.PlayerEvent;

    // Helper function to properly decode base64 with UTF-8 support
    const decodeBase64UTF8 = (base64String: string): string => {
      const binaryString = atob(base64String);
      const bytes = Uint8Array.from(binaryString, char => char.charCodeAt(0));
      return new TextDecoder('utf-8').decode(bytes);
    };

    const clearRecommendations = () => {
      this.cancelAnimations();
      for (const component of this.getComponents().slice()) {
        if (component instanceof MusoraStandardEndScreenItem) {
          this.removeComponent(component);
        }
      }
      this.updateComponents();
      this.getDomElement().removeClass(this.prefixCss('recommendations'));
    };

    const setupUpNextScreen = (data: UpNextData) => {
      clearRecommendations();

      // Always create exactly one tile regardless of recommendations
      this.addComponent(
        new MusoraUpNextEndScreenItem(
          {
            itemConfig: null, // Not using recommendations data
            cssClasses: ['musora-up-next-end-screen-item'],
            player: player,
            uimanager: uimanager,
            parentEndScreen: this,
          },
          data,
        ),
      );

      this.updateComponents(); // create container DOM elements
      this.getDomElement().addClass(this.prefixCss('recommendations'));
    };

    const setupAwardEndScreen = (data: AwardData) => {
      clearRecommendations();

      this.addComponent(
        new MusoraAwardEndScreenItem(
          {
            itemConfig: null, // Not using recommendations data
            cssClasses: ['musora-award-end-screen-item'],
            player: player,
            uimanager: uimanager,
            parentEndScreen: this,
          },
          data,
        ),
      );

      this.updateComponents(); // create container DOM elements
      this.getDomElement().addClass(this.prefixCss('recommendations'));
    };

    // uimanager.getConfig().events.onUpdated.subscribe(setupRecommendations);
    // Remove recommendations and hide overlay when source is unloaded

    // player.on(PlayerEvent.SourceLoaded, () => {
    //   console.log('showing end screen');
    // setupUpNextScreen({
    //   title: 'Chorus & Outro',
    //   subtitle: 'Dreamfall',
    //   thumbnail:
    //     'https://i.vimeocdn.com/video/2024105170-4d38d750f3deeb57b3e03d5f5df160e40032bd4d5c1b30d2ade46ff1e14f2cd8-d?mw=1100&mh=620',
    //   delay: 5,
    // });
    // setupAwardEndScreen({
    //   award: 'https://cdn.sanity.io/files/4032r8py/staging/9470587f03479b7c1f8019c3cbcbdfe12aa267f3.png',
    //   lessons: 52,
    //   minutes: 345,
    //   skills: 5,
    // });
    // this.show();
    // });

    if (window.bitmovin?.customMessageHandler) {
      onEndScreenMessage('showUpNextEndScreen', (data?: string) => {
        if (data) {
          try {
            // Decode base64 data with proper UTF-8 handling
            const jsonString = decodeBase64UTF8(data);
            const parsed = JSON.parse(jsonString);

            // Legacy end screen (MusoraStandardEndScreenLegacy) handles payloads without the app's flag.
            if (!parsed.endScreenAnimationsEnabled) {
              return;
            }

            // Send confirmation back to React Native with decoded data
            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenMessageReceived',
                JSON.stringify({
                  type: 'upnext',
                  data: parsed,
                }),
              );
            }

            if (typeof parsed.animationsEnabled === 'boolean') {
              setAnimationsEnabled(parsed.animationsEnabled);
            }
            setupUpNextScreen(parsed);
            this.show();

            // Send success confirmation
            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenShown',
                JSON.stringify({
                  type: 'upnext',
                  isHidden: this.isHidden(),
                }),
              );
            }
          } catch (error) {
            // Send error back to React Native with better error details
            if (window.bitmovin?.customMessageHandler) {
              const errorDetails = {
                type: 'upnext',
                message: error instanceof Error ? error.message : String(error),
                stack: error instanceof Error ? error.stack : undefined,
                name: error instanceof Error ? error.name : undefined,
                errorType: typeof error,
                errorString: String(error),
              };
              window.bitmovin.customMessageHandler.sendAsynchronous('endScreenError', JSON.stringify(errorDetails));
            }
          }
        }
      });

      onEndScreenMessage('showAwardEndScreen', (data?: string) => {
        if (data) {
          try {
            // Decode base64 data with proper UTF-8 handling
            const jsonString = decodeBase64UTF8(data);
            const parsed = JSON.parse(jsonString);

            // Legacy end screen (MusoraStandardEndScreenLegacy) handles payloads without the app's flag.
            if (!parsed.endScreenAnimationsEnabled) {
              return;
            }

            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenMessageReceived',
                JSON.stringify({
                  type: 'award',
                  data: parsed,
                }),
              );
            }

            if (typeof parsed.animationsEnabled === 'boolean') {
              setAnimationsEnabled(parsed.animationsEnabled);
            }
            setupAwardEndScreen(parsed);
            this.show();

            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenShown',
                JSON.stringify({
                  type: 'award',
                  isHidden: this.isHidden(),
                }),
              );
            }
          } catch (error) {
            if (window.bitmovin?.customMessageHandler) {
              const errorDetails = {
                type: 'award',
                message: error instanceof Error ? error.message : String(error),
                stack: error instanceof Error ? error.stack : undefined,
                name: error instanceof Error ? error.name : undefined,
                errorType: typeof error,
                errorString: String(error),
              };
              window.bitmovin.customMessageHandler.sendAsynchronous('endScreenError', JSON.stringify(errorDetails));
            }
          }
        }
      });

      onEndScreenMessage('hideEndScreen', (data?: string) => {
        this.hide();
      });

      onEndScreenMessage('stopCountdown', () => {
        this.getComponents().forEach(component => {
          if (component instanceof MusoraUpNextEndScreenItem) {
            component.stopTimer();
            component.onStopCountdown();
          }
        });
      });

      onEndScreenMessage('setTabletMode', (data?: string) => {
        const isTablet = data ? JSON.parse(data) : true;
        if (isTablet) {
          this.getDomElement().addClass(this.prefixCss('tablet'));
        } else {
          this.getDomElement().removeClass(this.prefixCss('tablet'));
        }
      });

      onEndScreenMessage('setLandscapeMode', (data?: string) => {
        const isLandscape = data ? JSON.parse(data) : true;
        if (isLandscape) {
          this.getDomElement().addClass(this.prefixCss('landscape'));
        } else {
          this.getDomElement().removeClass(this.prefixCss('landscape'));
        }
      });

      // RN settings toggle for the ring/award animations' sound effects (whoosh/chime/sparkle).
      onEndScreenMessage('setAnimationSoundsEnabled', (data?: string) => {
        setAnimationSoundsEnabled(data ? JSON.parse(data) : true);
      });

      // RN Settings > Audio Controls > Animation volume slider, 0 to 1 as a string.
      onEndScreenMessage('setAnimationVolume', (data?: string) => {
        setAnimationVolume(data ? parseFloat(data) : 1);
      });

      // RN Settings > Video Player Settings > Animations toggle.
      onEndScreenMessage('setAnimationsEnabled', (data?: string) => {
        setAnimationsEnabled(data ? JSON.parse(data) : true);
      });
    }
  }
}

/**
 * Configuration interface for the {@link MusoraStandardEndScreenItem}
 */
interface MusoraStandardEndScreenItemConfig extends ComponentConfig {
  itemConfig: RecommendationConfig | null;
  player?: PlayerAPI;
  uimanager?: UIInstanceManager;
  parentEndScreen?: MusoraStandardEndScreen;
}

/**
 * An item of the {@link MusoraStandardEndScreen}. Used only internally in {@link MusoraStandardEndScreen}.
 */
class MusoraStandardEndScreenItem extends Component<MusoraStandardEndScreenItemConfig> {
  // class MusoraStandardEndScreenItem extends Component<MusoraStandardEndScreenItemConfig> {

  countdownTimer: NodeJS.Timeout;
  countdownValue: number;

  private animationsCancelled = false;
  // The thumbnail only takes presses once it's actually on screen — during the full-screen reveal
  // its slot is hidden (and may be covered by the stage), so a tap there must not navigate.
  private isRevealSettled = false;
  private animationTimers: ReturnType<typeof setTimeout>[] = [];
  private viewportCleanups: (() => void)[] = [];
  private animationComponents: Component<ComponentConfig>[] = [];

  constructor(config: MusoraStandardEndScreenItemConfig) {
    super(config);

    this.config = this.mergeConfig(
      config,
      {
        cssClass: 'ui-musora-standard-end-screen-item',
        itemConfig: null, // this must be passed in from outside
      },
      this.config,
    );
  }

  protected markRevealSettled(): void {
    this.isRevealSettled = true;
  }

  /** Thumbnail tap: asks the app to go to the next lesson, but only once the thumbnail is showing. */
  onCardPress(index: number): void {
    if (!this.isRevealSettled) {
      return;
    }
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onCardPress', JSON.stringify({ index }));
    }
  }

  /** Registers an animated component so cancelAnimations() can stop it. */
  protected trackAnimated<T extends Component<ComponentConfig>>(component: T): T {
    this.animationComponents.push(component);
    return component;
  }

  /** Runs `callback` (once per frame at most) whenever the viewport changes — rotation, entering or
   * leaving fullscreen — until cancelAnimations(). The app's landscape class lands a beat after the
   * resize and changes padding without another one, so that class flipping counts too. */
  private onViewportResize(itemElement: DOM, callback: () => void): void {
    let frame = 0;
    const run = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!this.animationsCancelled) {
          callback();
        }
      });
    };
    addEventListener('resize', run);

    // The item is still detached when it registers, so the root can only be found a frame later.
    let observer: MutationObserver | undefined;
    const attachFrame = requestAnimationFrame(() => {
      const root = itemElement.get(0)?.closest(`.${this.prefixCss('ui-musora-standard-end-screen')}`);
      if (root) {
        observer = new MutationObserver(run);
        observer.observe(root, { attributes: true, attributeFilter: ['class'] });
      }
    });

    this.viewportCleanups.push(() => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(attachFrame);
      removeEventListener('resize', run);
      observer?.disconnect();
    });
  }

  private scheduleAnimation(callback: () => void, delayMs: number): void {
    this.animationTimers.push(
      setTimeout(() => {
        if (!this.animationsCancelled) {
          callback();
        }
      }, delayMs),
    );
  }

  /** Stops the reveal sequence mid-flight (timers, ring/award animations); nothing after it fires. */
  cancelAnimations(): void {
    this.animationsCancelled = true;
    this.animationTimers.forEach(timer => clearTimeout(timer));
    this.animationTimers = [];
    this.animationComponents.forEach(component => component.release());
    this.animationComponents = [];
    this.viewportCleanups.forEach(cleanup => cleanup());
    this.viewportCleanups = [];
  }

  setupTimer(duration: number): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
    }
    this.countdownValue = duration;
    this.countdownTimer = setInterval(() => {
      // Check if timer was cleared (stopCountdown was called)
      if (!this.countdownTimer) {
        return;
      }

      this.countdownValue--;

      const timerElement = document.querySelector(`.${this.prefixCss('timer')}`);
      if (timerElement) {
        timerElement.textContent = this.countdownValue.toString();
      }
      if (this.countdownValue <= 0) {
        if (this.countdownTimer && window.bitmovin?.customMessageHandler) {
          window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenAutoAction');
        }
        if (this.countdownTimer) {
          clearInterval(this.countdownTimer);
          this.countdownTimer = null;
        }
      }
    }, 1000);
  }

  stopTimer(): void {
    // Clear the timer first to prevent race conditions
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    // Set countdown to 0 to indicate stopped state
    this.countdownValue = 0;
  }

  onClose(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenClose');
    }
    if (this.config.parentEndScreen) {
      this.config.parentEndScreen.hide();
    }
    // Controls were hidden on finish; closing hands the player back to the viewer.
    this.config.uimanager?.getUI().showUi();
  }

  onBack(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
    }
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenBack');
    }
  }

  onCancel(): void {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
    }
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenCancel');
    }
  }

  onReplay(): void {
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenReplay');
    }
  }

  onAction(): void {
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onEndScreenAction');
    }
  }

  /** Builds a {@link MusoraAwardFlip} for `award`, landing flip-capable (locked face, ready for
   * `playFlip`) or directly on the earned face (`staticEarned`) when it won't be flipped. */
  protected buildAwardFlip(
    size: number,
    award: NonNullable<UpNextData['award']>,
    staticEarned: boolean,
  ): MusoraAwardFlip {
    const awardFlip = this.trackAnimated(new MusoraAwardFlip({ size }));
    // Template art (awardTemplate) is a blank badge shape needing the brand logo drawn on top —
    // a final pre-composed `award` image already has its own logo baked in.
    const logo = !award.award ? award.awardLogo : undefined;
    awardFlip.setAward(
      staticEarned
        ? { front: award.award || award.awardTemplate || '', logo, brand: award.awardBrand }
        : {
            front: award.award || award.awardTemplate || '',
            unearned: award.awardTemplateUnearned,
            back: award.awardBack || award.awardBackTemplate,
            logo,
            brand: award.awardBrand,
          },
    );
    return awardFlip;
  }

  /** Fits the full-screen reveal (and the up-next slot derived from it) to the player: both grow
   * with the space below the header, within their min/max sizes. */
  private measureRingSizing(itemElement: DOM, topRow: DOM): { top: number; stageScale: number; slotSize: number } {
    const itemRect = itemElement.get(0)!.getBoundingClientRect();
    const topRowRect = topRow.get(0)!.getBoundingClientRect();
    const top = topRowRect.bottom - itemRect.top + RING_INTRO_TOP_GAP_PX;
    // itemElement is stretched to its .container-wrapper parent's content box (already net of
    // that parent's own padding), so itemRect itself is the real safe/clipped boundary.
    const availableHeight = itemRect.height - top - RING_INTRO_TOP_GAP_PX;
    const stageScale = Math.min(
      RING_INTRO_MAX_SCALE,
      Math.max(RING_INTRO_MIN_SCALE, availableHeight / RING_INTRO_SIZE),
    );
    const slotSize = Math.min(
      UP_NEXT_RING_SLOT_MAX_SIZE,
      Math.max(UP_NEXT_RING_SLOT_SIZE, RING_INTRO_SIZE * stageScale * RING_SLOT_RATIO),
    );
    return { top, stageScale, slotSize };
  }

  private applyRingSlotSize(itemElement: DOM, slotSize: number): void {
    const style = itemElement.get(0)!.style;
    style.setProperty('--ring-slot-size', `${slotSize}px`);
    style.setProperty('--ring-slot-scale', `${slotSize / RING_INTRO_SIZE}`);
  }

  /** Shared "stage big below topRow, run playAnimation, then scale+translate into slot's live
   * rect while revealTargets fade in" mechanism — used by both the up-next and award reveals. */
  protected stageAndSettle(
    itemElement: DOM,
    topRow: DOM,
    slot: DOM,
    revealTargets: DOM[],
    buildInner: (inner: DOM) => void,
    playAnimation: (onDone: () => void) => void,
    onSettled: () => void,
  ): void {
    revealTargets.forEach(target => target.addClass(this.prefixCss('pre-reveal')));

    const stage = new DOM('div', { class: this.prefixCss('ring-intro-stage') });
    const inner = new DOM('div', { class: this.prefixCss('ring-intro-inner') });
    buildInner(inner);
    stage.append(inner);
    itemElement.append(stage);

    // One frame later, not synchronously: itemElement is still detached here (caller hasn't
    // returned yet), so rects would read all-zero.
    requestAnimationFrame(() => {
      if (this.animationsCancelled) {
        return;
      }
      const { top, stageScale, slotSize } = this.measureRingSizing(itemElement, topRow);
      this.applyRingSlotSize(itemElement, slotSize);
      stage.css({ top: `${top}px` });
      stage.get(0)!.style.setProperty('--ring-intro-stage-scale', `${stageScale}`);
    });

    // Points the ring at the slot's live rect (see below for why the stage scale is divided out).
    const applySettleTransform = (): void => {
      const introRect = inner.get(0)!.getBoundingClientRect();
      const slotRect = slot.get(0)!.getBoundingClientRect();
      if (introRect.width === 0) {
        return;
      }
      const scale = slotRect.width / introRect.width;
      // `inner` sits inside the scaled stage, so its translate is in that scaled space: convert the
      // on-screen distance back, or the ring lands short of the slot whenever the stage shrank.
      const stageScale = introRect.width / (inner.get(0)!.offsetWidth || introRect.width);
      const dx = (slotRect.left + slotRect.width / 2 - (introRect.left + introRect.width / 2)) / stageScale;
      const dy = (slotRect.top + slotRect.height / 2 - (introRect.top + introRect.height / 2)) / stageScale;

      inner.get(0)!.style.setProperty('--ring-intro-settle-transform', `translate(${dx}px, ${dy}px) scale(${scale})`);
      inner.get(0)!.style.setProperty('--ring-intro-settle-duration', `${RING_INTRO_SETTLE_DURATION_MS}ms`);
    };

    let isSettled = false;
    const settle = (): void => {
      if (this.animationsCancelled) {
        return;
      }
      applySettleTransform();
      stage.addClass(this.prefixCss('ring-intro-settling'));
      isSettled = true;

      revealTargets.forEach(target => target.removeClass(this.prefixCss('pre-reveal')));
      this.scheduleAnimation(onSettled, RING_INTRO_SETTLE_DURATION_MS);
    };

    // Rotation / fullscreen: refit the reveal and slot, and re-aim a ring that already landed.
    this.onViewportResize(itemElement, () => {
      if (itemElement.get(0)!.getBoundingClientRect().width === 0) {
        return;
      }
      const { top, stageScale, slotSize } = this.measureRingSizing(itemElement, topRow);
      this.applyRingSlotSize(itemElement, slotSize);
      stage.css({ top: `${top}px` });
      stage.get(0)!.style.setProperty('--ring-intro-stage-scale', `${stageScale}`);
      if (!isSettled) {
        return;
      }
      // Measure from the un-settled position, with no transition so it doesn't visibly swing.
      const innerElement = inner.get(0)!;
      innerElement.style.transition = 'none';
      stage.removeClass(this.prefixCss('ring-intro-settling'));
      applySettleTransform();
      stage.addClass(this.prefixCss('ring-intro-settling'));
      void innerElement.offsetWidth;
      innerElement.style.transition = '';
    });

    this.scheduleAnimation(() => playAnimation(settle), RING_INTRO_START_DELAY_MS);
  }

  /** Weekly -> Daily -> Award reveal sequence, with weekly/daily/award each excluded per their own
   * already-met/already-shown rules — shared by the up-next and award end screens. */
  protected playRingAndAwardReveal(
    itemElement: DOM,
    topRow: DOM,
    slot: DOM,
    revealTargets: DOM[],
    data: { dailyProgress?: RingProgress; weeklyProgress?: RingProgress; award?: UpNextData['award'] },
    onSettled: () => void,
    // The up-next slot resizes with the player; the award item's slot is sized by its own CSS.
    dynamicSlot = false,
  ): void {
    const award = data.award;
    if (!award && !data.dailyProgress && !data.weeklyProgress) {
      // Progress genuinely absent (not just unchanged) and no award: nothing to show at all.
      onSettled();
      return;
    }

    const weeklyProgress = data.weeklyProgress ?? FALLBACK_RING_PROGRESS;
    const dailyProgress = data.dailyProgress ?? FALLBACK_RING_PROGRESS;
    const sequence: IMusoraEndScreenProgressRingsSequence = {
      weeklyFrom: weeklyProgress.from,
      weeklyTo: weeklyProgress.to,
      dailyFrom: dailyProgress.from,
      dailyTo: dailyProgress.to,
      dailyGoal: dailyProgress.goal,
    };

    const includeWeekly = weeklyProgress.from < weeklyProgress.goal && weeklyProgress.from !== weeklyProgress.to;
    const includeDaily =
      dailyProgress.from < dailyProgress.goal && !(dailyProgress.to < dailyProgress.goal && !includeWeekly);
    const includeAward = !!award && !award.alreadyEarned;

    if (!animationsEnabled || (!includeWeekly && !includeDaily && !includeAward)) {
      // Nothing earns a full-screen reveal — land directly in the slot, no overlay/fade-in.
      const slotSize = dynamicSlot ? RING_INTRO_SIZE : UP_NEXT_RING_SLOT_SIZE;
      // Authored at full size and scaled to the slot, which is only measurable once attached.
      const content = dynamicSlot ? new DOM('div', { class: this.prefixCss('ring-slot-content') }) : slot;
      if (dynamicSlot) {
        slot.append(content);
        const fitSlot = (): void =>
          this.applyRingSlotSize(itemElement, this.measureRingSizing(itemElement, topRow).slotSize);
        requestAnimationFrame(() => {
          if (!this.animationsCancelled) {
            fitSlot();
          }
        });
        this.onViewportResize(itemElement, fitSlot);
      }
      if (award) {
        content.append(this.buildAwardFlip(slotSize, award, true).getDomElement());
      } else {
        const dailyRing = this.trackAnimated(
          new MusoraDailyProgressRing({ size: slotSize, noGoal: dailyProgress.noGoal }),
        );
        content.append(dailyRing.getDomElement());
        // Holds the starting value until the screen is fully visible.
        dailyRing.animateProgress(dailyProgress.from, dailyProgress.from, dailyProgress.goal, { silent: true });
        this.scheduleAnimation(() => {
          dailyRing.animateProgress(dailyProgress.from, dailyProgress.to, dailyProgress.goal, {
            silent: !animationsEnabled,
          });
        }, END_SCREEN_FADE_IN_MS);
      }
      onSettled();
      return;
    }

    const showRings = includeWeekly || includeDaily;
    const rings = showRings
      ? this.trackAnimated(
          new MusoraEndScreenProgressRings({
            size: RING_INTRO_SIZE,
            weeklyTotalSegments: data.weeklyProgress?.goal ?? FALLBACK_WEEKLY_TOTAL_SEGMENTS,
            dailyNoGoal: data.dailyProgress?.noGoal,
            weeklyNoGoal: data.weeklyProgress?.noGoal,
          }),
        )
      : undefined;
    // staticEarned (not includeAward): an already-earned award rides along statically here;
    // a genuinely new one plays its own flip below instead.
    const awardFlip = award ? this.buildAwardFlip(RING_INTRO_SIZE, award, !includeAward) : undefined;

    let ringFace: DOM | undefined;
    let awardFace: DOM | undefined;

    this.stageAndSettle(
      itemElement,
      topRow,
      slot,
      revealTargets,
      inner => {
        if (rings && awardFlip) {
          // Both legs play in sequence — cross-fade rings/award (no transition is defined for this
          // combination, unlike the rings' own flip).
          ringFace = new DOM('div', { class: this.prefixCss('ring-award-flip-face') }).addClass(
            this.prefixCss('ring-award-flip-face-visible'),
          );
          awardFace = new DOM('div', { class: this.prefixCss('ring-award-flip-face') });
          ringFace.append(rings.getDomElement());
          awardFace.append(awardFlip.getDomElement());
          inner.append(ringFace);
          inner.append(awardFace);
        } else if (rings) {
          // getDomElement() must run first — primeBaseline() operates on the DOM it lazily builds.
          inner.append(rings.getDomElement());
        } else if (awardFlip) {
          inner.append(awardFlip.getDomElement());
        }
        rings?.primeBaseline(sequence, includeWeekly);
      },
      onDone => {
        const playAwardThenSettle = (): void => {
          if (!awardFlip) {
            onDone();
            return;
          }
          if (ringFace && awardFace) {
            ringFace.removeClass(this.prefixCss('ring-award-flip-face-visible'));
            awardFace.addClass(this.prefixCss('ring-award-flip-face-visible'));
          }
          if (includeAward) {
            awardFlip.playFlip(onDone);
          } else {
            // Award was passed but already earned — ride along statically, no flip/celebration.
            onDone();
          }
        };

        if (rings) {
          rings.playSequence(sequence, { includeWeekly }, () => {
            if (awardFlip) {
              playAwardThenSettle();
            } else {
              onDone();
            }
          });
        } else {
          playAwardThenSettle();
        }
      },
      onSettled,
    );
  }
}

enum EndScreenVariant {
  Unreleased = 'unreleased',
  CourseComplete = 'course-complete',
  Locked = 'locked',
}

/** A daily/weekly practice-progress ring's pre/post-lesson values. */
interface RingProgress {
  from: number;
  to: number;
  goal: number;
  /** User chose "No Goal": goal is the default, but the ring's goal copy is hidden/replaced. */
  noGoal?: boolean;
}

interface UpNextData {
  title: string;
  subtitle: string;
  thumbnail: string;
  delay: number;
  /**
   * Optional UI variant hint.
   * - 'unreleased' – shows unreleased styling & messaging (no countdown, single Go Home CTA)
   * - 'course-complete' – shows Course Complete styling with BACK TO HOME / PLAY NOW CTAs and no countdown
   * - 'locked' – shows locked overlay on the thumbnail, no countdown, primary CTA defaults to "Unlock Next Lesson"
   */
  variant?: EndScreenVariant;
  unreleasedText?: string;
  disableCountdown?: boolean;
  /** True when the cancel/secondary button should call `onReplay` instead of `onCancel` —
   * `disableCountdown` alone can't distinguish this from a "Back to Home" cancel button, which
   * also disables the countdown but must still call `onCancel`. */
  cancelTriggersReplay?: boolean;
  /** Override label for the primary action button (Play Now / Go Home / Unlock Next Lesson). */
  actionLabel?: string;
  /** Override label for the secondary/cancel button. */
  cancelLabel?: string;
  /** Daily practice-seconds ring. Combined with `weeklyProgress` into a reveal sequence (see `playRingIntro`) in place of the award art when no `award` is set. */
  dailyProgress?: RingProgress;
  /** Weekly practice-days ring. See `dailyProgress`. */
  weeklyProgress?: RingProgress;
  /** When set, shows the award art instead of either progress ring (e.g. a path-complete award earned mid up-next flow). */
  award?: Pick<
    AwardData,
    'award' | 'awardTemplate' | 'awardTemplateUnearned' | 'awardBack' | 'awardBackTemplate' | 'awardLogo' | 'awardBrand'
  > & {
    /** The caller already showed this award's reveal on a prior screen — skip its flip/exit-celebration here. */
    alreadyEarned?: boolean;
  };
  /**
   * The next lesson's own name, shown on the small content card.
   * Distinct from the base `title`, which is the header's status line (e.g. "Lesson complete! Two more to go.").
   * Only used by the "standard" (no `variant`) layout — other variants keep showing `title`/`subtitle` on the card.
   */
  lessonTitle?: string;
  /** Overrides the small label shown in place of "Up Next" when `disableCountdown` is set (e.g.
   * "Keep it going" for a My Path session-complete screen). Standard variant only. */
  upNextLabel?: string;
  /** Carries the RN Animations toggle on the payload itself so the reveal it gates can't race the
   * separate `setAnimationsEnabled` bridge message — see the handler below. */
  animationsEnabled?: boolean;
}

class MusoraUpNextEndScreenItem extends MusoraStandardEndScreenItem {
  data: UpNextData;
  private upNextTextElement: DOM | null = null;
  private cancelButtonElement: DOM | null = null;
  private cancelButtonHandler: (() => void) | null = null;
  private shouldUseCountdown = false;

  constructor(config: MusoraStandardEndScreenItemConfig, data: UpNextData) {
    super(config);
    this.data = data;
    // Only counts down when countdown is enabled and variant supports it. Started later, once
    // playRingIntro's own reveal has settled (toDomElement below) — not here, or it'd tick down
    // underneath the ring/award reveal animation instead of after it.
    this.shouldUseCountdown =
      !data.disableCountdown &&
      data.variant !== EndScreenVariant.Unreleased &&
      data.variant !== EndScreenVariant.CourseComplete &&
      data.variant !== EndScreenVariant.Locked;
    this.countdownValue = this.shouldUseCountdown ? data.delay : 0;
  }

  protected toDomElement(): DOM {
    const itemElement = new DOM(
      'div',
      {
        id: this.config.id || '',
        class: this.getCssClasses(),
      },
      this,
    );

    const isStandardVariant = this.data.variant === undefined;

    // "Standard" layout: header shows the status title (not a countdown), content row shows a
    // ring-or-award slot beside a compact next-lesson card with its own "Starting in N" countdown.
    // Other variants (unreleased/course-complete/locked) keep their existing header+content layout
    // unchanged — those combined with a ring aren't covered yet.
    if (isStandardVariant) {
      const topRow = new DOM('div', { class: this.prefixCss('top-row') });

      const backButton = new DOM('button', { class: this.prefixCss('back-button') });
      backButton.on('click', this.onBack.bind(this));

      const topTitle = new DOM('div', { class: this.prefixCss('top-title') }).html(this.data.title);

      const closeButton = new DOM('button', { class: this.prefixCss('close-button') });
      closeButton.on('click', this.onClose.bind(this));

      topRow.append(backButton);
      topRow.append(topTitle);
      topRow.append(closeButton);
      itemElement.append(topRow);

      const contentRow = new DOM('div', { class: this.prefixCss('content-row') });

      // Ring-or-award slot: award art takes priority, else whichever progress ring was sent.
      // Always sized at UP_NEXT_RING_SLOT_SIZE, the settled post-animation size. Left empty here,
      // just reserving layout space — playRingIntro below renders into it directly (static or via
      // the full-screen overlay sequence), per the end-screen-animation-variants exclusion rules.
      const ringSlot = new DOM('div', { class: this.prefixCss('up-next-ring-slot') });
      contentRow.append(ringSlot);

      const divider = new DOM('div', { class: this.prefixCss('divider') });
      contentRow.append(divider);

      const nextLessonColumn = new DOM('div', { class: this.prefixCss('next-lesson-column') });

      const upNextText = new DOM('div', { class: this.prefixCss('up-next-text') });
      if (this.data.disableCountdown) {
        upNextText.html(this.data.upNextLabel || 'Up Next');
      } else {
        upNextText.html('Starting in ');
        const timer = new DOM('span', { class: this.prefixCss('timer') }).html(this.countdownValue.toString());
        upNextText.append(timer);
      }
      this.upNextTextElement = upNextText;
      nextLessonColumn.append(upNextText);

      const nextLessonCard = new DOM('div', { class: this.prefixCss('next-lesson-card') });
      const thumbnail = new DOM('div', { class: this.prefixCss('thumbnail') }).css({
        'background-image': `url(${this.data.thumbnail})`,
      });
      thumbnail.on('click', this.onCardPress.bind(this, 0));
      const lessonTitle = new DOM('div', { class: this.prefixCss('title') }).html(this.data.lessonTitle || '');
      nextLessonCard.append(thumbnail);
      nextLessonCard.append(lessonTitle);
      nextLessonColumn.append(nextLessonCard);

      contentRow.append(nextLessonColumn);
      itemElement.append(contentRow);

      const buttonRow = new DOM('div', { class: this.prefixCss('button-row') });
      const cancelLabel = this.data.cancelLabel || (this.data.disableCountdown ? 'Replay' : 'Cancel');
      const playNowLabel = this.data.actionLabel || 'Play Now';

      const cancelButton = new DOM('button', { class: this.prefixCss('cancel-button') }).html(cancelLabel);
      if (this.data.cancelTriggersReplay ?? this.data.disableCountdown) {
        cancelButton.on('click', this.onReplay.bind(this));
      } else {
        this.cancelButtonHandler = this.onCancel.bind(this);
        cancelButton.on('click', this.cancelButtonHandler!);
        this.cancelButtonElement = cancelButton;
      }

      const playNowButton = new DOM('button', { class: this.prefixCss('play-now-button') }).html(playNowLabel);
      playNowButton.on('click', this.onAction.bind(this));

      buttonRow.append(cancelButton);
      buttonRow.append(playNowButton);
      itemElement.append(buttonRow);

      // Header title stays visible throughout; only these three fade in if/when a full-screen
      // reveal plays. playRingAndAwardReveal no-ops (leaves ringSlot empty) if nothing to show.
      this.playRingAndAwardReveal(
        itemElement,
        topRow,
        ringSlot,
        [divider, nextLessonColumn, buttonRow],
        { dailyProgress: this.data.dailyProgress, weeklyProgress: this.data.weeklyProgress, award: this.data.award },
        () => {
          this.markRevealSettled();
          if (this.shouldUseCountdown) {
            this.setupTimer(this.data.delay);
          }
        },
        true,
      );

      return itemElement;
    }

    // Row 1: "Up Next in 5" text and replay button
    const topRow = new DOM('div', {
      class: this.prefixCss('top-row'),
    });

    const backButton = new DOM('button', {
      class: this.prefixCss('back-button'),
    });

    backButton.on('click', this.onBack.bind(this));

    const upNextText = new DOM('div', {
      class: this.prefixCss('up-next-text'),
    });

    if (this.data.variant === EndScreenVariant.Unreleased) {
      // For unreleased variant, just show "Up Next" without timer
      upNextText.html('Up Next');
    } else if (this.data.variant === EndScreenVariant.CourseComplete) {
      upNextText.html('Course Complete');
    } else if (this.data.variant === EndScreenVariant.Locked) {
      upNextText.html('Up Next');
    } else if (this.data.disableCountdown) {
      // Standard variant with countdown disabled - show post-Cancel state immediately
      upNextText.html('Up Next');
    } else {
      // Standard variant with countdown enabled - show timer
      upNextText.html('Up Next in ');
      const timer = new DOM('span', {
        class: this.prefixCss('timer'),
      }).html(this.countdownValue.toString());
      upNextText.append(timer);
    }

    this.upNextTextElement = upNextText;

    const closeButton = new DOM('button', {
      class: this.prefixCss('close-button'),
    });

    closeButton.on('click', this.onClose.bind(this));

    topRow.append(backButton);
    topRow.append(upNextText);
    topRow.append(closeButton);
    itemElement.append(topRow);

    // Row 2: Thumbnail and text content side by side
    const contentRow = new DOM('div', {
      class: this.prefixCss('content-row'),
    });

    // Thumbnail
    const thumbnail = new DOM('div', {
      class: this.prefixCss('thumbnail'),
    }).css({
      'background-image': `url(${this.data.thumbnail})`,
    });

    if (this.data.variant === 'locked') {
      const lockedCover = new DOM('div', {
        class: this.prefixCss('locked'),
      });
      thumbnail.append(lockedCover);
    }

    // No full-screen reveal in these variants, so the thumbnail is visible from the start.
    this.markRevealSettled();
    if (this.data.variant !== EndScreenVariant.Unreleased) {
      thumbnail.on('click', this.onCardPress.bind(this, 0));
    }
    contentRow.append(thumbnail);

    // Text area with title, subtitle, and buttons
    const textArea = new DOM('div', {
      class: this.prefixCss('text-area'),
    });

    // Content text container
    const contentText = new DOM('div', {
      class: this.prefixCss('content-text'),
    });

    const title = new DOM('div', {
      class: this.prefixCss('title'),
    }).html(this.data.title);

    const subtitle = new DOM('div', {
      class: this.prefixCss('subtitle'),
    }).html(this.data.subtitle);

    contentText.append(title);
    contentText.append(subtitle);

    // Add unreleased text for unreleased variant
    if (this.data.variant === 'unreleased' && this.data.unreleasedText) {
      const unreleasedText = new DOM('div', {
        class: this.prefixCss('unreleased-text'),
      }).html(this.data.unreleasedText);
      contentText.append(unreleasedText);
    }

    textArea.append(contentText);

    // Button row inside text area
    const buttonRow = new DOM('div', {
      class: this.prefixCss('button-row'),
    });

    if (this.data.variant === 'unreleased') {
      // Unreleased variant: show single "Go Home" button
      const goHomeButton = new DOM('button', {
        class: this.prefixCss('go-home-button'),
      }).html(this.data.actionLabel || 'Go Home');

      goHomeButton.on('click', this.onAction.bind(this));
      buttonRow.append(goHomeButton);
    } else {
      // Standard / course-complete / locked variants: same behavior, different labels
      const isLockedVariant = this.data.variant === 'locked';
      const isCourseCompleteVariant = this.data.variant === 'course-complete';
      // Only apply disableCountdown behavior to standard variant (not course-complete or locked)
      const isCountdownDisabled = !isCourseCompleteVariant && !isLockedVariant && this.data.disableCountdown;
      let defaultCancelLabel = 'Cancel';
      let defaultPlayNowLabel = 'Play Now';
      if (isCourseCompleteVariant) {
        defaultCancelLabel = 'Back To Home';
      } else if (isLockedVariant) {
        defaultPlayNowLabel = 'Unlock Next Lesson';
        // Locked has no countdown to cancel — secondary action goes straight to Replay.
        defaultCancelLabel = 'Replay';
      } else if (isCountdownDisabled) {
        // When countdown is disabled (standard variant only), show Replay (post-Cancel state)
        defaultCancelLabel = 'Replay';
      }
      const cancelLabel = this.data.cancelLabel || defaultCancelLabel;
      const playNowLabel = this.data.actionLabel || defaultPlayNowLabel;

      const cancelButton = new DOM('button', {
        class: this.prefixCss('cancel-button'),
      }).html(cancelLabel);

      if (isLockedVariant || (this.data.cancelTriggersReplay ?? isCountdownDisabled)) {
        cancelButton.on('click', this.onReplay.bind(this));
      } else {
        this.cancelButtonHandler = this.onCancel.bind(this);
        cancelButton.on('click', this.cancelButtonHandler!);
        this.cancelButtonElement = cancelButton;
      }

      const playNowButton = new DOM('button', {
        class: this.prefixCss('play-now-button'),
      }).html(playNowLabel);

      playNowButton.on('click', this.onAction.bind(this));

      buttonRow.append(cancelButton);
      buttonRow.append(playNowButton);
    }

    contentRow.append(textArea);
    itemElement.append(contentRow);
    itemElement.append(buttonRow);

    return itemElement;
  }

  onCancel(): void {
    super.onCancel();
    if (this.upNextTextElement) {
      this.upNextTextElement.html('Up Next');
    }
    // Only a real "pause the live countdown" Cancel becomes Replay — not a "Back to Home"/
    // locked button that happens to share this same click handler.
    if (!this.data.disableCountdown && this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }

  onStopCountdown(): void {
    if (this.upNextTextElement) {
      this.upNextTextElement.html('Up Next');
    }
    if (!this.data.disableCountdown && this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }
}

interface AwardData {
  /** Header status title (e.g. "Great job! Learning Path Complete!"). */
  title: string;
  /** Override label for the primary action button (e.g. "Start Next Path"). */
  actionLabel?: string;
  award?: string;
  awardTemplate?: string;
  // "Unearned"/locked and "back" faces for the award-reveal flip. When either is missing, the
  // flip is skipped and the earned artwork renders statically, same as before this existed.
  awardTemplateUnearned?: string;
  awardBack?: string;
  awardBackTemplate?: string;
  awardLogo?: string;
  awardBrand?: string;
  lessons: number;
  minutes: number;
  skills: number;
  cancelLabel?: string;
  /** Not shown by this layout today (stats take the slot instead) — kept for payload symmetry with UpNextData. */
  dailyProgress?: RingProgress;
  /** Not shown by this layout today (stats take the slot instead) — kept for payload symmetry with UpNextData. */
  weeklyProgress?: RingProgress;
  /** Carries the RN Animations toggle on the payload itself so the reveal it gates can't race the
   * separate `setAnimationsEnabled` bridge message — see the handler below. */
  animationsEnabled?: boolean;
}

class MusoraAwardEndScreenItem extends MusoraStandardEndScreenItem {
  data: AwardData;

  constructor(config: MusoraStandardEndScreenItemConfig, data: AwardData) {
    super(config);
    this.data = data;
  }

  protected toDomElement(): DOM {
    const itemElement = new DOM(
      'div',
      {
        id: this.config.id || '',
        class: this.getCssClasses(),
      },
      this,
    );

    // Top row with title and close button
    const topRow = new DOM('div', {
      class: this.prefixCss('top-row'),
    });

    const backButton = new DOM('button', {
      class: this.prefixCss('back-button'),
    });

    backButton.on('click', this.onBack.bind(this));

    const topTitle = new DOM('div', {
      class: this.prefixCss('top-title'),
    }).html(this.data.title);

    const closeButton = new DOM('button', {
      class: this.prefixCss('close-button'),
    });

    closeButton.on('click', this.onClose.bind(this));

    topRow.append(backButton);
    topRow.append(topTitle);
    topRow.append(closeButton);
    itemElement.append(topRow);

    // Center row with award & info
    const contentRow = new DOM('div', {
      class: this.prefixCss('content-row'),
    });

    const awardImage = this.data.award || this.data.awardTemplate;
    // Reserves the final settled position/size (CSS: .content-row .award) — left empty and
    // filled in below the full-size overlay version settles on top of it (see stageAndSettle).
    const awardSlot = new DOM('div', { class: this.prefixCss('award') });
    contentRow.append(awardSlot);

    if (!awardImage && this.data.awardLogo) {
      const awardLogoClasses = [this.prefixCss('award-logo')];
      if (this.data.awardBrand) {
        awardLogoClasses.push(this.prefixCss(`award-logo-${this.data.awardBrand}`));
      }

      awardSlot.append(
        new DOM('div', {
          class: awardLogoClasses.join(' '),
        }).css({
          'background-image': 'url(' + this.data.awardLogo + ')',
        }),
      );
    }

    const info = new DOM('div', {
      class: this.prefixCss('info'),
    });

    const lessons = new DOM('div', {
      class: this.prefixCss('lessons'),
    })
      .append(
        new DOM('span', {
          class: this.prefixCss('info-count'),
        }).html(`${this.data.lessons}`),
      )
      .append(
        new DOM('span', {
          class: this.prefixCss('info-label'),
        }).html(' Lessons Completed'),
      );

    const minutes = new DOM('div', {
      class: this.prefixCss('minutes'),
    })
      .append(
        new DOM('span', {
          class: this.prefixCss('info-count'),
        }).html(`${this.data.minutes}`),
      )
      .append(
        new DOM('span', {
          class: this.prefixCss('info-label'),
        }).html(' Minutes Practiced'),
      );

    const skills = new DOM('div', {
      class: this.prefixCss('skills'),
    })
      .append(
        new DOM('span', {
          class: this.prefixCss('info-count'),
        }).html(`${this.data.skills}`),
      )
      .append(
        new DOM('span', {
          class: this.prefixCss('info-label'),
        }).html(' Skills Learned'),
      );

    info.append(lessons);
    info.append(minutes);
    info.append(skills);

    contentRow.append(info);

    itemElement.append(contentRow);

    // Bottom row with buttons
    const buttonRow = new DOM('div', {
      class: this.prefixCss('button-row'),
    });

    const cancelButton = new DOM('button', {
      class: this.prefixCss('cancel-button'),
    }).html(this.data.cancelLabel || 'Go TO METHOD');

    cancelButton.on('click', this.onCancel.bind(this));

    const playNowButton = new DOM('button', {
      class: this.prefixCss('action-button'),
    }).html(this.data.actionLabel || 'Start Next Path');

    playNowButton.on('click', this.onAction.bind(this));

    buttonRow.append(cancelButton);
    buttonRow.append(playNowButton);

    itemElement.append(buttonRow);

    // Same Weekly -> Daily -> Award reveal sequence as the up-next screen's ring/award.
    this.playRingAndAwardReveal(
      itemElement,
      topRow,
      awardSlot,
      [info, buttonRow],
      {
        dailyProgress: this.data.dailyProgress,
        weeklyProgress: this.data.weeklyProgress,
        award: awardImage ? this.data : undefined,
      },
      () => {},
    );

    return itemElement;
  }
}
