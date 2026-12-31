/** Paseo keeps inactive panels mounted. A composer is a sibling of the chat. */
export const CHAT = '[data-testid="agent-chat-scroll"]';

export function isVisible(element: Element): boolean {
  return (
    element.checkVisibility?.({ visibilityProperty: true }) ?? element.getClientRects().length > 0
  );
}

export function visibleChats(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(CHAT)).filter(isVisible);
}

/** The closest ancestor with a single visible chat identifies the pane. */
export function chatFor(node: EventTarget | null): HTMLElement | null {
  let element = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  for (; element; element = element.parentElement) {
    if (element.matches(CHAT)) return isVisible(element) ? (element as HTMLElement) : null;
    const chats = visibleChats(element);
    if (chats.length) return chats.length === 1 ? chats[0]! : null;
  }
  return null;
}

type Composer = HTMLTextAreaElement | HTMLInputElement;
const COMPOSER =
  "textarea[data-composer-input], input[data-composer-input], [data-composer-input] textarea, [data-composer-input] input";

/** Do not cross a split boundary looking for a composer in a different conversation. */
export function composerFor(surface: Element): Composer | null {
  const chat = surface.closest(CHAT);
  if (!chat || !isVisible(chat)) return null;
  for (let pane = chat.parentElement; pane; pane = pane.parentElement) {
    if (visibleChats(pane).length !== 1) return null;
    const inputs = Array.from(pane.querySelectorAll<Composer>(COMPOSER)).filter(isVisible);
    if (inputs.length === 0) continue;
    const input = inputs[0]!;
    if (inputs.length > 1 || input.disabled || input.readOnly || input.selectionStart === null) {
      return null;
    }
    return chatFor(input) === chat ? input : null;
  }
  return null;
}
