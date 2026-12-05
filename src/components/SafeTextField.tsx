import React, { useCallback, useLayoutEffect, useRef } from 'react';

export function flushFieldValue(
  ref: React.RefObject<HTMLInputElement | HTMLTextAreaElement | null>,
  fallbackValue: string
): string {
  return ref.current?.value ?? fallbackValue;
}

function assignRef<T>(
  forwardedRef: React.ForwardedRef<T>,
  node: T | null
): void {
  if (typeof forwardedRef === 'function') {
    forwardedRef(node);
  } else if (forwardedRef) {
    forwardedRef.current = node;
  }
}

export interface SafeInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> {
  value: string;
  onValueChange?: (nextValue: string) => void;
}

export const SafeInput = React.forwardRef<HTMLInputElement, SafeInputProps>(
  (
    {
      value,
      onValueChange,
      onChange,
      onKeyDown,
      onCompositionStart,
      onCompositionEnd,
      dir = 'auto',
      ...rest
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLInputElement | null>(null);
    const composingRef = useRef(false);
    const lastEmittedRef = useRef<string>(value);

    const setRef = useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node;
        assignRef(forwardedRef, node);
      },
      [forwardedRef]
    );

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el || composingRef.current) return;
      // Protect active typing from parent re-renders or lagging state echoes
      if (document.activeElement === el && value === lastEmittedRef.current) {
        return;
      }
      if (el.value !== value) {
        el.value = value;
      }
      lastEmittedRef.current = value;
    }, [value]);

    return (
      <input
        {...rest}
        ref={setRef}
        dir={dir}
        defaultValue={value}
        onCompositionStart={(e) => {
          composingRef.current = true;
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          const next = e.currentTarget.value;
          lastEmittedRef.current = next;
          onValueChange?.(next);
          onCompositionEnd?.(e);
        }}
        onChange={(e) => {
          const next = e.target.value;
          lastEmittedRef.current = next;
          onValueChange?.(next);
          onChange?.(e);
        }}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            (e.nativeEvent.isComposing || composingRef.current || e.keyCode === 229)
          ) {
            e.preventDefault();
            return;
          }
          onKeyDown?.(e);
        }}
      />
    );
  }
);

SafeInput.displayName = 'SafeInput';

export interface SafeTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> {
  value: string;
  onValueChange?: (nextValue: string) => void;
  autoResize?: boolean;
  maxAutoHeight?: number;
  submitOnEnter?: boolean;
  onEnterSubmit?: () => void;
}

export const SafeTextarea = React.forwardRef<HTMLTextAreaElement, SafeTextareaProps>(
  (
    {
      value,
      onValueChange,
      onChange,
      onKeyDown,
      onCompositionStart,
      onCompositionEnd,
      autoResize = false,
      maxAutoHeight = 160,
      submitOnEnter = false,
      onEnterSubmit,
      dir = 'auto',
      rows = 1,
      ...rest
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);
    const composingRef = useRef(false);
    const lastEmittedRef = useRef<string>(value);

    const adjustHeight = useCallback(
      (el: HTMLTextAreaElement | null) => {
        if (!el || !autoResize) return;
        el.style.height = 'auto';
        const nextHeight = Math.min(el.scrollHeight, maxAutoHeight);
        el.style.height = `${Math.max(nextHeight, 36)}px`;
        el.style.overflowY = el.scrollHeight > maxAutoHeight ? 'auto' : 'hidden';
      },
      [autoResize, maxAutoHeight]
    );

    const setRef = useCallback(
      (node: HTMLTextAreaElement | null) => {
        innerRef.current = node;
        assignRef(forwardedRef, node);
        if (node && autoResize) {
          adjustHeight(node);
        }
      },
      [forwardedRef, autoResize, adjustHeight]
    );

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      if (!composingRef.current) {
        const activeEcho =
          document.activeElement === el && value === lastEmittedRef.current;
        if (!activeEcho) {
          if (el.value !== value) {
            el.value = value;
          }
          lastEmittedRef.current = value;
        }
      }
      if (autoResize) {
        adjustHeight(el);
      }
    }, [value, autoResize, adjustHeight]);

    return (
      <textarea
        {...rest}
        ref={setRef}
        rows={rows}
        dir={dir}
        defaultValue={value}
        onCompositionStart={(e) => {
          composingRef.current = true;
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          const next = e.currentTarget.value;
          lastEmittedRef.current = next;
          onValueChange?.(next);
          if (autoResize) adjustHeight(e.currentTarget);
          onCompositionEnd?.(e);
        }}
        onChange={(e) => {
          const next = e.target.value;
          lastEmittedRef.current = next;
          onValueChange?.(next);
          if (autoResize) adjustHeight(e.currentTarget);
          onChange?.(e);
        }}
        onKeyDown={(e) => {
          if (
            submitOnEnter &&
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            !composingRef.current &&
            e.keyCode !== 229
          ) {
            const isFinePointer =
              typeof window !== 'undefined' &&
              typeof window.matchMedia === 'function' &&
              window.matchMedia('(pointer: fine)').matches;
            if (isFinePointer) {
              e.preventDefault();
              onEnterSubmit?.();
              return;
            }
          }
          onKeyDown?.(e);
        }}
      />
    );
  }
);

SafeTextarea.displayName = 'SafeTextarea';
