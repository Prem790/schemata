"use client";

import { LazyMotion, MotionConfig } from "motion/react";

const features = () => import("./motionFeatures").then((m) => m.default);

/**
 * Motion setup for the app.
 * - LazyMotion loads the domAnimation features after first paint (a separate chunk); use `m.div` (not `motion.div`)
 *   inside it. Elements render without animation until the features arrive, a fraction of a second later.
 * - reducedMotion="user" turns movement off for people who ask their system for reduced motion.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
