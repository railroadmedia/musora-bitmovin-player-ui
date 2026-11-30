import { ContainerConfig, Container } from './Container';
import { Component, ComponentConfig } from './Component';
import { DOM } from '../DOM';
import { UIInstanceManager } from '../UIManager';
import { HugeReplayButton } from './buttons/HugeReplayButton';
import { RecommendationConfig } from '../UIConfig';
import { PlayerAPI } from 'bitmovin-player';
import { MusoraEndScreenProgressRings } from './MusoraEndScreenProgressRings';
import { MusoraAwardFlip } from './MusoraAwardFlip';
import { setAnimationSoundsEnabled } from './SoundEffects';

/**
 * Overlays the player and displays recommended videos for Musora standard end screen.
 *
 * @category Containers
 */

// POC ONLY — see MusoraAwardEndScreenItem.toDomElement. Must be false on main.
const PROGRESS_RING_POC_ONLY = true;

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

    const setupMethodSessionScreen = (data: MethodSessionData) => {
      clearRecommendations();

      this.addComponent(
        new MusoraMethodSessionEndScreenItem(
          {
            itemConfig: null, // Not using recommendations data
            cssClasses: ['musora-method-session-end-screen-item'],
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
    // setupMethodSessionScreen({
    //   lessons: [
    //     {
    //       thumbnail: 'https://i.vimeocdn.com/video/2024105170-4d38d750f3deeb57b3e03d5f5df160e40032bd4d5c1b30d2ade46ff1e14f2cd8-d?mw=1100&mh=620',
    //       status: 'completed',
    //     },
    //     {
    //       thumbnail: 'https://i.vimeocdn.com/video/2024105170-4d38d750f3deeb57b3e03d5f5df160e40032bd4d5c1b30d2ade46ff1e14f2cd8-d?mw=1100&mh=620',
    //       status: 'next',
    //     },
    //     {
    //       thumbnail: 'https://i.vimeocdn.com/video/2024105170-4d38d750f3deeb57b3e03d5f5df160e40032bd4d5c1b30d2ade46ff1e14f2cd8-d?mw=1100&mh=620',
    //       status: 'locked',
    //     },
    //   ],
    //   sessionCompleted: true,
    //   completedText: 'Great job! Today’s Method session has been completed.',
    //   nextLessonDelay: 5,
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
      window.bitmovin.customMessageHandler.on('showUpNextEndScreen', (data?: string) => {
        if (data) {
          try {
            // Decode base64 data with proper UTF-8 handling
            const jsonString = decodeBase64UTF8(data);
            const parsed = JSON.parse(jsonString);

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

      window.bitmovin.customMessageHandler.on('showMethodSessionEndScreen', (data?: string) => {
        if (data) {
          try {
            // Decode base64 data with proper UTF-8 handling
            const jsonString = decodeBase64UTF8(data);
            const parsed = JSON.parse(jsonString);

            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenMessageReceived',
                JSON.stringify({
                  type: 'method',
                  data: parsed,
                }),
              );
            }

            setupMethodSessionScreen(parsed);
            this.show();

            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenShown',
                JSON.stringify({
                  type: 'method',
                  isHidden: this.isHidden(),
                }),
              );
            }
          } catch (error) {
            if (window.bitmovin?.customMessageHandler) {
              const errorDetails = {
                type: 'method',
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

      window.bitmovin.customMessageHandler.on('showAwardEndScreen', (data?: string) => {
        if (data) {
          try {
            // Decode base64 data with proper UTF-8 handling
            const jsonString = decodeBase64UTF8(data);
            const parsed = JSON.parse(jsonString);

            if (window.bitmovin?.customMessageHandler) {
              window.bitmovin.customMessageHandler.sendAsynchronous(
                'endScreenMessageReceived',
                JSON.stringify({
                  type: 'award',
                  data: parsed,
                }),
              );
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

      window.bitmovin.customMessageHandler.on('hideEndScreen', (data?: string) => {
        this.hide();
      });

      window.bitmovin.customMessageHandler.on('stopCountdown', () => {
        this.getComponents().forEach(component => {
          if (component instanceof MusoraUpNextEndScreenItem || component instanceof MusoraMethodSessionEndScreenItem) {
            component.stopTimer();
            component.onStopCountdown();
          }
        });
      });

      window.bitmovin.customMessageHandler.on('setTabletMode', (data?: string) => {
        const isTablet = data ? JSON.parse(data) : true;
        if (isTablet) {
          this.getDomElement().addClass(this.prefixCss('tablet'));
        } else {
          this.getDomElement().removeClass(this.prefixCss('tablet'));
        }
      });

      window.bitmovin.customMessageHandler.on('setLandscapeMode', (data?: string) => {
        const isLandscape = data ? JSON.parse(data) : true;
        if (isLandscape) {
          this.getDomElement().addClass(this.prefixCss('landscape'));
        } else {
          this.getDomElement().removeClass(this.prefixCss('landscape'));
        }
      });

      // RN settings toggle for the ring/award animations' sound effects (whoosh/chime/sparkle).
      window.bitmovin.customMessageHandler.on('setAnimationSoundsEnabled', (data?: string) => {
        setAnimationSoundsEnabled(data ? JSON.parse(data) : true);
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

  onCardPress(index: number): void {
    if (window.bitmovin?.customMessageHandler) {
      window.bitmovin.customMessageHandler.sendAsynchronous('onCardPress', JSON.stringify({ index }));
    }
  }
}

enum EndScreenVariant {
  Unreleased = 'unreleased',
  CourseComplete = 'course-complete',
  Locked = 'locked',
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
  /** Override label for the primary action button (Play Now / Go Home / Unlock Next Lesson). */
  actionLabel?: string;
  /** Override label for the secondary/cancel button. */
  cancelLabel?: string;
}

class MusoraUpNextEndScreenItem extends MusoraStandardEndScreenItem {
  data: UpNextData;
  private upNextTextElement: DOM | null = null;
  private cancelButtonElement: DOM | null = null;
  private cancelButtonHandler: (() => void) | null = null;

  constructor(config: MusoraStandardEndScreenItemConfig, data: UpNextData) {
    super(config);
    this.data = data;
    // Only setup timer when countdown is enabled and variant supports it
    const shouldUseCountdown =
      !data.disableCountdown &&
      data.variant !== EndScreenVariant.Unreleased &&
      data.variant !== EndScreenVariant.CourseComplete &&
      data.variant !== EndScreenVariant.Locked;
    if (shouldUseCountdown) {
      this.setupTimer(data.delay);
    } else {
      // When countdown is disabled, set countdownValue to 0 so DOM checks don't fail
      this.countdownValue = 0;
    }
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
    thumbnail.on('click', this.onCardPress.bind(this, 0));

    if (this.data.variant === 'locked') {
      const lockedCover = new DOM('div', {
        class: this.prefixCss('locked'),
      });
      thumbnail.append(lockedCover);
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

      if (isLockedVariant || isCountdownDisabled) {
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
    if (this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }

  onStopCountdown(): void {
    if (this.upNextTextElement) {
      this.upNextTextElement.html('Up Next');
    }
    if (this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }
}

enum MethodSessionStatus {
  Completed = 'completed',
  Next = 'next',
  Upcoming = 'upcoming',
  Locked = 'locked',
}

interface MethodSessionData {
  lessons: {
    thumbnail: string;
    status: MethodSessionStatus;
    /** When true, render this lesson with the locked overlay and label, regardless of status. */
    need_access?: boolean;
  }[];
  sessionCompleted: boolean;
  completedText: string;
  nextLessonDelay: number;
  /**
   * Optional UI variant hint.
   * - 'locked' – disables the countdown auto-advance and primary CTA defaults to "Unlock Next Lesson".
   *   Per-lesson lock overlays are driven by each lesson's `need_access` flag.
   */
  variant?: 'locked';
  /** Override label for the primary action button (Play Now / Keep Going / Unlock Next Lesson). */
  actionLabel?: string;
  /** Override label for the secondary/cancel button. */
  cancelLabel?: string;
  /** Override the title shown when the session is complete. */
  sessionCompletedTitle?: string;
  /** When true, disable countdown and auto-advance, showing post-Cancel state instead. */
  disableCountdown?: boolean;
}

class MusoraMethodSessionEndScreenItem extends MusoraStandardEndScreenItem {
  data: MethodSessionData;
  private nextLabelElement: DOM | null = null;
  private cancelButtonElement: DOM | null = null;
  private cancelButtonHandler: (() => void) | null = null;

  constructor(config: MusoraStandardEndScreenItemConfig, data: MethodSessionData) {
    super(config);
    this.data = data;
    if (!data.sessionCompleted && !data.disableCountdown && data.variant !== 'locked') {
      this.setupTimer(data.nextLessonDelay);
    } else {
      // When countdown is disabled or sessionCompleted, set countdownValue to 0
      this.countdownValue = 0;
    }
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

    const topRow = new DOM('div', {
      class: this.prefixCss('top-row'),
    });

    const backButton = new DOM('button', {
      class: this.prefixCss('back-button'),
    });

    backButton.on('click', this.onBack.bind(this));

    const topTitle = new DOM('div', {
      class: this.prefixCss('top-title'),
    }).html(
      this.data.sessionCompleted
        ? this.data.sessionCompletedTitle || 'Method Session Complete!'
        : "Here's What To Do Today",
    );

    const closeButton = new DOM('button', {
      class: this.prefixCss('close-button'),
    });

    closeButton.on('click', this.onClose.bind(this));

    topRow.append(backButton);
    topRow.append(topTitle);
    topRow.append(closeButton);
    itemElement.append(topRow);

    // Center row with suggested lessons
    const contentRow = new DOM('div', {
      class: this.prefixCss('content-row'),
    });

    const thumbnailContainer = new DOM('div', {
      class: this.prefixCss('thumbnail-container'),
    });

    contentRow.append(thumbnailContainer);

    this.data.lessons.forEach((item, index) => {
      // need_access takes priority over completion: if the user has lost access,
      // show the lock even if they previously completed the lesson
      const isLocked = item.need_access;
      const isCompleted = !isLocked && (item.status === MethodSessionStatus.Completed || this.data.sessionCompleted);

      const contentItem = new DOM('div', {
        class: this.prefixCss('session-step'),
      });

      const thumbnail = new DOM('div', {
        class: this.prefixCss('thumbnail'),
      }).css({
        'background-image': 'url(' + item.thumbnail + ')',
      });

      thumbnail.on('click', this.onCardPress.bind(this, index));

      if (isLocked) {
        const cover = new DOM('div', {
          class: this.prefixCss('locked'),
        });

        thumbnail.append(cover);
      } else if (isCompleted) {
        const cover = new DOM('div', {
          class: this.prefixCss('completed'),
        });

        thumbnail.append(cover);
      }

      contentItem.append(thumbnail);

      if (!this.data.sessionCompleted) {
        if (item.status === MethodSessionStatus.Next) {
          // Render timer only if countdown is enabled and active (not disabled or completed)
          const hasCountdown =
            !this.data.disableCountdown && this.countdownValue !== undefined && this.countdownValue > 0;
          const label = new DOM('div', {
            class: hasCountdown ? `${this.prefixCss(`label`)} ${this.prefixCss('time')}` : `${this.prefixCss(`label`)}`,
          }).html(hasCountdown ? 'Starting in ' : 'Up Next');

          if (hasCountdown) {
            const time = new DOM('span', {
              class: this.prefixCss('timer'),
            }).html(this.countdownValue.toString());
            label.append(time);
            this.nextLabelElement = label;
          }

          contentItem.append(label);
        } else if (isLocked || item.status === MethodSessionStatus.Locked) {
          const label = new DOM('div', {
            class: `${this.prefixCss(`label`)} ${this.prefixCss('locked')}`,
          }).html('Locked');

          contentItem.append(label);
        } else if (item.status === MethodSessionStatus.Completed) {
          const label = new DOM('div', {
            class: `${this.prefixCss(`label`)} ${this.prefixCss('completed')}`,
          }).html('Completed');

          contentItem.append(label);
        } else if (item.status === MethodSessionStatus.Upcoming) {
          const label = new DOM('div', {
            class: `${this.prefixCss(`label`)}`,
          }).html('Upcoming');

          contentItem.append(label);
        }
      }

      thumbnailContainer.append(contentItem);
    });

    if (this.data.sessionCompleted) {
      const completeContainer = new DOM('div', {
        class: this.prefixCss('complete-container'),
      });

      const completeImage = new DOM('div', {
        class: this.prefixCss('complete-image'),
      }).html('');

      const completeText = new DOM('div', {
        class: this.prefixCss('complete-text'),
      }).html(this.data.completedText);

      completeContainer.append(completeImage);
      completeContainer.append(completeText);
      contentRow.append(completeContainer);
    }

    itemElement.append(contentRow);

    // Button row inside text area
    const buttonRow = new DOM('div', {
      class: this.prefixCss('button-row'),
    });

    const isLockedVariant = this.data.variant === 'locked';
    const isCountdownDisabled = this.data.disableCountdown && !this.data.sessionCompleted;
    let defaultCancelLabel = this.data.sessionCompleted ? 'Back to Home' : 'Cancel';
    let defaultPlayNowLabel = this.data.sessionCompleted ? 'Keep Going' : 'Play Now';
    if (isLockedVariant) {
      defaultPlayNowLabel = 'Unlock Next Lesson';
      // Locked has no countdown to cancel — secondary action goes straight to Replay.
      defaultCancelLabel = 'Replay';
    } else if (isCountdownDisabled) {
      // When countdown is disabled, show Replay (post-Cancel state)
      defaultCancelLabel = 'Replay';
    }

    const cancelButton = new DOM('button', {
      class: this.prefixCss('cancel-button'),
    }).html(this.data.cancelLabel || defaultCancelLabel);

    if (isLockedVariant || isCountdownDisabled) {
      cancelButton.on('click', this.onReplay.bind(this));
    } else {
      this.cancelButtonHandler = this.onCancel.bind(this);
      cancelButton.on('click', this.cancelButtonHandler!);
      this.cancelButtonElement = cancelButton;
    }

    const playNowButton = new DOM('button', {
      class: this.prefixCss('play-now-button'),
    }).html(this.data.actionLabel || defaultPlayNowLabel);

    playNowButton.on('click', this.onAction.bind(this));

    buttonRow.append(cancelButton);
    buttonRow.append(playNowButton);

    itemElement.append(buttonRow);

    return itemElement;
  }

  onCancel(): void {
    super.onCancel();
    if (this.nextLabelElement) {
      this.nextLabelElement.html('Up Next');
      this.nextLabelElement.removeClass(this.prefixCss('time'));
    }
    if (this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }

  onStopCountdown(): void {
    if (this.nextLabelElement) {
      this.nextLabelElement.html('Up Next');
      this.nextLabelElement.removeClass(this.prefixCss('time'));
    }
    if (this.cancelButtonElement && this.cancelButtonHandler) {
      this.cancelButtonElement.html('Replay');
      this.cancelButtonElement.off('click', this.cancelButtonHandler);
      this.cancelButtonElement.on('click', this.onReplay.bind(this));
    }
  }
}

interface AwardData {
  award?: string;
  awardTemplate?: string;
  // "Unearned"/locked and "back" faces for the award-reveal flip (Figma:
  // Custom-Goals-On-The-End-Screens, node 10601:225 "Award (spin)"). When either is missing, the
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

    // POC ONLY — remove this whole block once daily/weekly progress is wired through real
    // IEndScreen data (see .claude/docs/planning/musoraapp-end-screen-progress-rings.md).
    // Shows nothing but the combined weekly->daily reveal sequence, full-screen, so it's easy to
    // eyeball end to end.
    if (PROGRESS_RING_POC_ONLY) {
      itemElement.css({
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        height: '100%',
        width: '100%',
        'min-height': '0',
        'min-width': '0',
      });
      const rings = new MusoraEndScreenProgressRings({ weeklyTotalSegments: 4 });
      itemElement.append(rings.getDomElement());
      setTimeout(() => {
        rings.playSequence({
          weeklyFrom: 3,
          weeklyTo: 4,
          dailyFrom: 0,
          dailyTo: 12 * 60 + 43,
          dailyGoal: 10 * 60,
        });
      }, 400);
      return itemElement;
    }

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
    }).html('Great job! Learning Path Complete!');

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

    if (awardImage) {
      // Flip-capable (locked -> back -> earned) when both faces are present (Figma:
      // Custom-Goals-On-The-End-Screens, node 10601:225 "Award (spin)"); otherwise
      // MusoraAwardFlip.setAward lands directly on the earned face, same as the old static render.
      const awardFlip = new MusoraAwardFlip();
      awardFlip.setAward({
        front: awardImage,
        unearned: this.data.awardTemplateUnearned,
        back: this.data.awardBack || this.data.awardBackTemplate,
        brand: this.data.awardBrand,
      });
      contentRow.append(awardFlip.getDomElement());
      // Delayed so the flip plays after the end screen's own entry transition settles, not
      // underneath it — same separation as MusoraEndScreenProgressRings' POC trigger below.
      setTimeout(() => awardFlip.playFlip(), 400);
    } else {
      const award = new DOM('div', {
        class: this.prefixCss('award'),
      });

      if (this.data.awardLogo) {
        const awardLogoClasses = [this.prefixCss('award-logo')];
        if (this.data.awardBrand) {
          awardLogoClasses.push(this.prefixCss(`award-logo-${this.data.awardBrand}`));
        }

        award.append(
          new DOM('div', {
            class: awardLogoClasses.join(' '),
          }).css({
            'background-image': 'url(' + this.data.awardLogo + ')',
          }),
        );
      }

      contentRow.append(award);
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
    }).html('START NEXT PATH');

    playNowButton.on('click', this.onAction.bind(this));

    buttonRow.append(cancelButton);
    buttonRow.append(playNowButton);

    itemElement.append(buttonRow);

    return itemElement;
  }
}
