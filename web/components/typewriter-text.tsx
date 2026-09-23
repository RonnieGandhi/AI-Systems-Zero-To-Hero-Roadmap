"use client";

import React, { useState, useEffect } from "react";

export function TypewriterText({ 
  text, 
  delay = 0, 
  speed = 35,
  loopDelay = 8000,
  isActive = true
}: { 
  text: string; 
  delay?: number; 
  speed?: number;
  loopDelay?: number;
  isActive?: boolean;
}) {
  const [displayedText, setDisplayedText] = useState("");
  
  useEffect(() => {
    let timeout: NodeJS.Timeout;
    let index = 0;
    let isMounted = true;

    if (!isActive) {
      setDisplayedText("");
      return;
    }

    const typeChar = () => {
      if (!isMounted) return;
      
      if (index < text.length) {
        setDisplayedText(text.slice(0, index + 1));
        index++;
        // Add slight randomness to typing speed for realism
        timeout = setTimeout(typeChar, speed + (Math.random() * 20 - 10));
      } else {
        // Wait and then restart
        timeout = setTimeout(() => {
          if (isMounted) {
            index = 0;
            setDisplayedText("");
            typeChar();
          }
        }, loopDelay);
      }
    };

    const startTimeout = setTimeout(() => {
      if (isMounted) typeChar();
    }, delay);

    return () => {
      isMounted = false;
      clearTimeout(startTimeout);
      clearTimeout(timeout);
    };
  }, [text, delay, speed, loopDelay, isActive]);

  return (
    <span>
      {displayedText}
      <span className={`inline-block w-[2px] h-[0.7em] ml-[2px] bg-current ${isActive ? 'animate-pulse' : 'hidden'}`} style={{ verticalAlign: "baseline" }} />
    </span>
  );
}
