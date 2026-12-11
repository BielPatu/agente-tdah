import { useEffect, useRef, type RefObject } from 'react';
import {
  Keyboard,
  TextInput,
  type ScrollViewInstance,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

/** Space kept between the focused field and the top of the keyboard. */
const GAP = 24;

// Moving to another field while the keyboard is open fires no keyboard event: the app's
// text fields call `notifyInputFocused` so the screens can bring the new one into view.
const focusListeners = new Set<() => void>();
export function notifyInputFocused() {
  for (const listener of focusListeners) listener();
}

/**
 * Keeps the field being typed in above the keyboard: when the keyboard opens (or the focus
 * moves while it's open), scrolls `scrollRef` just enough to show it. Android apps are
 * edge-to-edge, so the window doesn't resize for the keyboard by itself.
 *
 * Returns `onScroll` to pass to the ScrollView (with scrollEventThrottle) so it knows where it is.
 */
export function useKeepFocusedInputVisible(scrollRef: RefObject<ScrollViewInstance | null>) {
  const offset = useRef(0);
  const keyboardTop = useRef<number | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    function reveal() {
      const input = TextInput.State.currentlyFocusedInput?.() as
        | { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void }
        | null;
      const top = keyboardTop.current;
      if (!input?.measureInWindow || top === null) return;
      input.measureInWindow((_x, y, _w, height) => {
        const overflow = y + height + GAP - top;
        if (overflow > 0) {
          scrollRef.current?.scrollTo({ y: offset.current + overflow, animated: true });
        }
      });
    }

    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      // Let the KeyboardAvoidingView padding settle first.
      clearTimeout(timer);
      timer = setTimeout(reveal, 80);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
    });
    const onFocus = () => {
      if (keyboardTop.current === null) return;
      clearTimeout(timer);
      timer = setTimeout(reveal, 50);
    };
    focusListeners.add(onFocus);
    return () => {
      clearTimeout(timer);
      show.remove();
      hide.remove();
      focusListeners.delete(onFocus);
    };
  }, [scrollRef]);

  return (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
  };
}
