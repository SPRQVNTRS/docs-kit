export type CopyOutcome = 'copied' | 'selected' | 'failed';

export interface CopyClipboardOptions {
  text: string;
  fallbackElement?: HTMLElement | null;
}

function canUseAsyncClipboard(): boolean {
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    return false;
  }
  if (typeof navigator.clipboard.writeText !== 'function') {
    return false;
  }
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return false;
  }
  return true;
}

function copyWithHiddenTextarea(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.readOnly = true;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  textarea.style.opacity = '0';

  document.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function selectFallbackElement(element: HTMLElement): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  const selection = window.getSelection();
  if (!selection) {
    return false;
  }
  try {
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } catch {
    return false;
  }
}

export async function copyTextToClipboard(
  options: CopyClipboardOptions,
): Promise<CopyOutcome> {
  if (canUseAsyncClipboard()) {
    try {
      await navigator.clipboard.writeText(options.text);
      return 'copied';
    } catch {
      // Fall through to execCommand fallback for plain HTTP or blocked clipboard API.
    }
  }

  if (copyWithHiddenTextarea(options.text)) {
    return 'copied';
  }

  if (options.fallbackElement && selectFallbackElement(options.fallbackElement)) {
    return 'selected';
  }

  return 'failed';
}
