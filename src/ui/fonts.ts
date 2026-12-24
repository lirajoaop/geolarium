import { Host_Grotesk } from "next/font/google";

/** One face for the whole game: tight in large titles, open and legible in small text. */
export const face = Host_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-body" });

export const fontVariables = face.variable;
