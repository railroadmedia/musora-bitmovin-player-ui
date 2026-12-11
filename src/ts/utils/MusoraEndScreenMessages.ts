declare const window: {
  bitmovin?: {
    customMessageHandler?: {
      on: (event: string, callback: (data?: string) => void) => void;
    };
  };
};

type MessageHandler = (data?: string) => void;

const handlers = new Map<string, MessageHandler[]>();

/**
 * Subscribes to a message from the native side. The new and the legacy end screen (see
 * MusoraStandardEndScreenLegacy) both listen to the same messages, so the native handler is
 * registered once per message and fanned out rather than assuming `on` accepts multiple handlers.
 */
export function onEndScreenMessage(message: string, handler: MessageHandler): void {
  const customMessageHandler = window.bitmovin?.customMessageHandler;
  if (!customMessageHandler) {
    return;
  }

  const existing = handlers.get(message);
  if (existing) {
    existing.push(handler);
    return;
  }

  const registered = [handler];
  handlers.set(message, registered);
  customMessageHandler.on(message, (data?: string) => registered.forEach(h => h(data)));
}
