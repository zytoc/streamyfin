import { atom } from "jotai";
import type { PangolinChallenge } from "./index";

/** Set when the tunnel requires user pairing; consumed by the pairing screen. */
export const pangolinChallengeAtom = atom<PangolinChallenge | null>(null);
