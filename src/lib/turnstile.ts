/**
 * Cloudflare Turnstile, which tells players from scripts before a sign-in code
 * is emailed. The auth server checks the token; this only obtains it. Without
 * the site key there is no challenge and nothing here is loaded.
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
export const CHALLENGE_ENABLED = Boolean(SITE_KEY);

/** Cloudflare requires its script to come from this address, never from a copy. */
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** How long the script and the challenge may take, together, while the player has nothing to do. */
const PATIENCE_MS = 20_000;
/** The narrowest container the regular widget fits. */
const REGULAR_WIDTH = 300;

type Options = {
  sitekey: string;
  language: string;
  theme: "light" | "dark" | "auto";
  size: "flexible" | "compact";
  appearance: "interaction-only";
  retry: "never";
  "refresh-expired": "never";
  callback: (token: string) => void;
  "error-callback": () => boolean;
  "timeout-callback": () => void;
  "unsupported-callback": () => void;
  "before-interactive-callback": () => void;
};

type Turnstile = {
  render: (container: HTMLElement, options: Options) => string | null | undefined;
  remove: (widget: string) => void;
};

let loading: Promise<Turnstile> | null = null;

function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      // Blocked or offline: the next call tries again.
      loading = null;
      script.remove();
      reject(new Error("Turnstile did not load"));
    };
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => {
      const { turnstile } = window as unknown as { turnstile?: Turnstile };
      if (turnstile) resolve(turnstile);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

/** Downloads the script ahead of the challenge. A failure is left for the challenge to report. */
export function prepareChallenge() {
  if (CHALLENGE_ENABLED) load().catch(() => {});
}

/**
 * Runs one challenge inside `container`, which stays empty unless Cloudflare
 * asks the player to interact, which `onInteraction` hears of. Returns the
 * token, good for a single request within five minutes, or null when none
 * could be had.
 */
export async function solveChallenge(
  container: HTMLElement,
  language: string,
  onInteraction: () => void,
): Promise<string | null> {
  let turnstile: Turnstile | undefined;
  let widget: string | null | undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const giveUp = () => resolve(null);
      let waiting = true;
      patience = setTimeout(() => {
        waiting = false;
        giveUp();
      }, PATIENCE_MS);
      load()
        .then((loaded) => {
          if (!waiting) return;
          turnstile = loaded;
          const theme = document.documentElement.dataset.theme;
          widget = turnstile.render(container, {
            sitekey: SITE_KEY!,
            language: language.toLowerCase(),
            theme: theme === "light" || theme === "dark" ? theme : "auto",
            size: container.clientWidth >= REGULAR_WIDTH ? "flexible" : "compact",
            appearance: "interaction-only",
            // Each request for a code runs a challenge of its own.
            retry: "never",
            "refresh-expired": "never",
            callback: resolve,
            "error-callback": () => {
              giveUp();
              return true;
            },
            "timeout-callback": giveUp,
            "unsupported-callback": giveUp,
            // From here on it is the player who takes the time.
            "before-interactive-callback": () => {
              clearTimeout(patience);
              onInteraction();
            },
          });
          if (!widget) giveUp();
        })
        .catch(reject);
    });
  } catch {
    return null;
  } finally {
    clearTimeout(patience);
    if (widget) turnstile?.remove(widget);
  }
}
