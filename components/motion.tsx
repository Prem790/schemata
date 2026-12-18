"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";

/**
 * Motion setup for the app.
 * - LazyMotion with domAnimation keeps the animation code small; use `m.div` (not `motion.div`) inside it.
 * - reducedMotion="user" turns movement off for people who ask their system for reduced motion.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
