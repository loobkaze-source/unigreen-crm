"use client";

import { createContext, useContext } from "react";
import type { Skin } from "@/lib/skins";

/** The signed-in user's personal skin; null (the standard look) for everyone else. */
const SkinContext = createContext<Skin | null>(null);

export const SkinProvider = SkinContext.Provider;
export const useSkin = () => useContext(SkinContext);
