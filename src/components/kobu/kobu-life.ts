import { REST, ease, type KobuPose } from "./kobu-engine";

/** What KOBU is doing in the conversation. */
export type KobuMood = "idle" | "listen" | "think" | "talk";

type Gesture = { name: GestureName; at: number };
type GestureName = "wave" | "hop" | "dance" | "peek" | "kick" | "stretch";

const LENGTH: Record<GestureName, number> = { wave: 4.1, hop: 1.3, dance: 3.6, peek: 3.2, kick: 2.8, stretch: 2.4 };
/** The small things he does by himself. Waving is kept for greeting people. */
const BY_HIMSELF: GestureName[] = ["hop", "dance", "peek", "peek", "kick", "stretch"];
/** Seconds without the mouse moving before he nods off. */
const SLEEPY = 120;

const between = (a: number, b: number) => a + Math.random() * (b - a);
/** In over the first `a` seconds, out over the last `b`. */
const inOut = (q: number, len: number, a: number, b: number) => ease(q / a) * ease((len - q) / b);

/**
 * Decides KOBU's pose from moment to moment: he breathes, blinks, follows the
 * mouse with his head, now and then does something of his own, and falls
 * asleep when nobody is there.
 */
export class KobuLife {
  mood: KobuMood = "idle";
  /** Where the mouse is from his face, -1..1 each way; null when unknown. */
  gaze: { x: number; y: number } | null = null;

  private t = 0;
  private blinkAt = 1.5;
  private nextAt = 9;
  private stirredAt = 0;
  private gesture: Gesture | null = null;
  /** The slowly changing part of the pose, eased towards its goal. */
  private slow = { lean: 0, headTurn: 0, headNod: 0, elbow: 0, happy: 0, sleep: 0, talk: 0, think: 0 };

  play(name: GestureName) {
    this.gesture = { name, at: this.t };
    this.nextAt = this.t + LENGTH[name] + between(9, 20);
  }

  /** Somebody moved the mouse or typed. */
  stir() {
    this.stirredAt = this.t;
  }

  get asleep() {
    return this.slow.sleep > 0.95;
  }

  /** The pose for a page that asked for no movement: only the mood shows. */
  still(): KobuPose {
    const think = this.mood === "think";
    return { ...REST, breeze: 0, lean: think ? 0.35 : 0, elbow: think ? 0.7 : 0, happy: this.mood === "talk" ? 1 : 0 };
  }

  step(dt: number): KobuPose {
    const t = (this.t += dt);
    const { mood, slow } = this;
    const sleepy = mood === "idle" && t - this.stirredAt > SLEEPY;
    const think = mood === "think";

    if (sleepy) this.gesture = null;
    else if (mood === "idle" && !this.gesture && t > this.nextAt)
      this.play(BY_HIMSELF[Math.floor(Math.random() * BY_HIMSELF.length)]);

    const gaze = sleepy || think ? null : this.gaze;
    const goal = {
      lean: sleepy ? 0.3 : think ? 0.38 : mood === "listen" ? -0.22 : 0,
      headTurn: think ? 0.3 : gaze ? gaze.x * 0.5 : 0,
      headNod: sleepy ? 0.2 : think ? -0.16 : gaze ? gaze.y * 0.2 : 0,
      elbow: think ? 0.8 : 0,
      happy: 0,
      sleep: sleepy ? 1 : 0,
      talk: mood === "talk" ? 1 : 0,
      think: think ? 1 : 0,
    };
    for (const k of Object.keys(goal) as (keyof typeof goal)[]) {
      // Dropping off takes a while; everything else is a glance.
      const rate = k === "sleep" && sleepy ? 1.2 : 6;
      slow[k] += (goal[k] - slow[k]) * (1 - Math.exp(-rate * dt));
    }

    const breath = Math.sin(t * (sleepy ? 1.3 : 2.1));
    const p: KobuPose = {
      ...REST,
      lean: slow.lean + slow.think * 0.08 * Math.sin(t * 1.6) + slow.talk * 0.12 * Math.sin(t * 2.2),
      headTurn: slow.headTurn,
      headNod: slow.headNod + slow.talk * 0.05 * Math.sin(t * 5.1) + slow.sleep * 0.04 * breath,
      elbow: slow.elbow + slow.talk * (0.35 + 0.3 * Math.sin(t * 3.1)),
      squash: 0.008 * breath * (1 + slow.sleep),
      mouth: slow.talk * Math.max(0, 0.45 + 0.35 * Math.sin(t * 13) + 0.2 * Math.sin(t * 7.3)),
      breeze: 0.3 - 0.15 * slow.sleep,
    };

    if (t > this.blinkAt) {
      const q = (t - this.blinkAt) / 0.2;
      p.blink = q < 1 ? Math.sin(q * Math.PI) : 0;
      // Now and then twice in a row, as people do.
      if (q >= 1) this.blinkAt = t + (Math.random() < 0.2 ? 0.12 : between(2, 5.5));
    }
    p.blink = Math.max(p.blink, slow.sleep);

    if (this.gesture) {
      const { name, at } = this.gesture;
      const q = t - at;
      if (q >= LENGTH[name]) this.gesture = null;
      else act(p, name, q);
    }
    return p;
  }
}

/** Adds a gesture, `q` seconds in, to the pose. */
function act(p: KobuPose, name: GestureName, q: number) {
  const len = LENGTH[name];
  switch (name) {
    case "wave": {
      // Shoulder, then elbow, then the hand; back down in the same order.
      const hand = ease((q - 0.95) / 0.25) * ease((len - 0.9 - q) / 0.3);
      p.wave = Math.max(0, Math.min(1, q / 1.05)) * Math.max(0, Math.min(1, (len - q) / 0.95));
      p.swing = hand * Math.sin((q - 1) * 2 * Math.PI * 1.45);
      p.happy = inOut(q - 0.3, len - 0.3, 0.5, 0.5);
      p.mouth = Math.max(p.mouth, p.happy);
      p.lean += 0.38 * inOut(q, len, 0.6, 0.7) - 0.13 * p.swing;
      break;
    }
    case "hop": {
      // Two hops: a crouch, off the ground, a soft landing.
      const c = (q % 0.65) / 0.65;
      const air = c > 0.25 && c < 0.8 ? Math.sin(((c - 0.25) / 0.55) * Math.PI) : 0;
      p.hop = 7 * air;
      p.squash += air ? -0.03 * air : 0.09 * Math.sin((c < 0.25 ? c / 0.25 : (c - 0.8) / 0.2) * Math.PI);
      p.happy = inOut(q, len, 0.2, 0.2);
      p.mouth = Math.max(p.mouth, p.happy);
      break;
    }
    case "dance": {
      const a = inOut(q, len, 0.5, 0.5);
      const beat = q * Math.PI * 2 * 0.95;
      p.step = 0.75 * a * Math.sin(beat);
      p.lean += 0.4 * a * Math.sin(beat);
      p.elbow = Math.max(p.elbow, a * (0.5 + 0.4 * Math.sin(beat)));
      p.headTurn *= 1 - a;
      p.happy = a;
      break;
    }
    case "peek": {
      const a = inOut(q, len, 0.4, 0.5);
      const side = Math.sin((q / len) * Math.PI * 2);
      p.headTurn = p.headTurn * (1 - a) + 0.6 * a * side;
      p.headNod *= 1 - a;
      p.lean += 0.25 * a * side;
      break;
    }
    case "kick": {
      const a = inOut(q, len, 0.6, 0.6);
      p.leg = a * (0.8 + 0.2 * Math.sin(q * 9));
      p.lean -= 0.12 * a;
      p.headNod += 0.12 * a;
      break;
    }
    case "stretch": {
      const a = inOut(q, len, 0.9, 0.5);
      p.squash -= 0.05 * a;
      p.headNod -= 0.14 * a;
      p.wave = Math.max(p.wave, 0.5 * a);
      p.blink = Math.max(p.blink, a);
      p.mouth = Math.max(p.mouth, 0.8 * a);
      break;
    }
  }
}
