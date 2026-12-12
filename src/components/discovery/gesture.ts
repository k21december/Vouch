// Pure swipe math, kept out of the component so it can be unit-tested.

export type Decision = "like" | "pass" | "none";

/** Fraction of the card width a drag must pass to commit. */
export const THRESHOLD = 0.3;
const MAX_ROTATION_DEG = 15;

/** Like past +30% of the width, pass past -30%, otherwise spring back. */
export function decide(dx: number, width: number): Decision {
    if (!(width > 0)) return "none";
    const limit = width * THRESHOLD;
    if (dx > limit) return "like";
    if (dx < -limit) return "pass";
    return "none";
}

/** CSS transform for a card dragged dx pixels: follow the finger, tilt a little. */
export function transformFor(dx: number): string {
    const deg = Math.max(-MAX_ROTATION_DEG, Math.min(MAX_ROTATION_DEG, dx / 20));
    return `translateX(${dx}px) rotate(${deg}deg)`;
}
