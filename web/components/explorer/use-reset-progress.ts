"use client";

import { useState } from "react";
import { emitLocalStorageUpdate, saveMap } from "./local-state";

type UseResetProgressResult = {
  isOpen: boolean;
  message: string;
  open: () => void;
  close: () => void;
  confirm: () => void;
};

/**
 * Encapsulates the open/confirm/cancel flow for the "Delete progress"
 * confirmation modal. Pass the localStorage key and a context-specific message.
 */
export function useResetProgress(storageKey: string, message: string): UseResetProgressResult {
  const [isOpen, setIsOpen] = useState(false);

  function open(): void {
    setIsOpen(true);
  }

  function close(): void {
    setIsOpen(false);
  }

  function confirm(): void {
    saveMap(storageKey, {});
    emitLocalStorageUpdate();
    setIsOpen(false);
  }

  return { isOpen, message, open, close, confirm };
}
