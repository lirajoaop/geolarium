import { cleanNickname } from "./nickname";
import { isTitleId, type TitleId } from "./titles";

/**
 * Choices the player makes on the profile, and how they follow the player
 * between devices. An account keeps one copy, replaced whole: the last write
 * to reach the server wins, and no clock of a device is ever compared.
 */

/** How Portuguese titles are written; neutral uses a slash ("Conhecedor/a"). */
export type Gender = "neutral" | "f" | "m";
export const GENDERS: readonly Gender[] = ["neutral", "f", "m"];

/** The part of the profile an account keeps. */
export type Choices = {
  /** What the player is called on their own pages, if they chose a name. */
  nickname: string | null;
  gender: Gender;
  /**
   * The title in use, shown on the lobby, atlas and profile, if the player picked one. An id only a
   * newer version of the game knows is kept, so that sending the profile back does not erase it.
   */
  title: string | null;
};

export type Profile = Choices & {
  /** Titles and level the unlock notice has shown on this device; null before its first look. */
  seen: { titles: TitleId[]; level: number } | null;
  /** Absent until an account adopts this profile. */
  sync?: ProfileSync;
};

/** Where the profile stands with an account's copy. */
export type ProfileSync = {
  owner: string;
  /** True once the account's copy was read or written here: from then on the profile is that account's. */
  shared: boolean;
  /** The choices as they were then, or at sign-in before that. Whatever differs was changed here since. */
  base: Choices;
};

/** A profile on its way to the account it belongs to. */
export type ProfilePush = {
  owner: string;
  profile: Choices;
  /** Set to leave alone a profile the account already has. */
  onlyIfNone: boolean;
};

/** Stores a profile and returns the one the account has afterwards. Throws `PushRefused` like `Remote.push`. */
export type ProfileRemote = { pushProfile(push: ProfilePush): Promise<unknown> };

const NO_CHOICES: Choices = { nickname: null, gender: "neutral", title: null };
export const EMPTY_PROFILE: Profile = { ...NO_CHOICES, seen: null };

/** The shape of a title's id, as the database accepts it (see the `player_profile` migration). */
const TITLE_SHAPE = /^[A-Za-z0-9:_-]{1,40}$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Reads choices saved here or on the server, with the default in place of whatever is malformed. */
function parseChoices(raw: unknown): Choices {
  if (!isObject(raw)) return NO_CHOICES;
  const { nickname, gender, title } = raw;
  return {
    nickname: typeof nickname === "string" ? cleanNickname(nickname) : null,
    gender: GENDERS.includes(gender as Gender) ? (gender as Gender) : "neutral",
    title: typeof title === "string" && TITLE_SHAPE.test(title) ? title : null,
  };
}

/** Reads a saved profile, dropping whatever is malformed. */
export function parseProfile(raw: unknown): Profile {
  if (!isObject(raw)) return EMPTY_PROFILE;
  const { seen, sync } = raw;
  const profile: Profile = {
    ...parseChoices(raw),
    seen:
      isObject(seen) && Array.isArray(seen.titles) && Number.isInteger(seen.level)
        ? { titles: seen.titles.filter(isTitleId), level: seen.level as number }
        : null,
  };
  if (isObject(sync) && typeof sync.owner === "string" && typeof sync.shared === "boolean" && isObject(sync.base)) {
    profile.sync = { owner: sync.owner, shared: sync.shared, base: parseChoices(sync.base) };
  }
  return profile;
}

const choicesOf = ({ nickname, gender, title }: Choices): Choices => ({ nickname, gender, title });

const sameChoices = (a: Choices, b: Choices) =>
  a.nickname === b.nickname && a.gender === b.gender && a.title === b.title;

const sameSync = (a: ProfileSync, b: ProfileSync | undefined) =>
  a.owner === b?.owner && a.shared === b.shared && sameChoices(a.base, b.base);

/** True when the player changed the profile here since it last matched the account's. */
export const hasUnsentChoices = (profile: Profile) =>
  profile.sync !== undefined && !sameChoices(profile, profile.sync.base);

/**
 * The profile as `owner` signs in. One that never was an account's is adopted;
 * one that is another account's stays with it, and the player starts blank.
 */
export function startProfileSync(profile: Profile, owner: string): Profile {
  if (profile.sync?.owner === owner) return profile;
  const mine = profile.sync?.shared ? { ...profile, ...NO_CHOICES } : profile;
  return { ...mine, sync: { owner, shared: false, base: choicesOf(mine) } };
}

/** The profile of an erased account, free for the next one to adopt. */
export function forgetProfileAccount(profile: Profile): Profile {
  return profile.sync ? { ...profile, sync: undefined } : profile;
}

/** The profile equal to the account's copy. The same object if it already was. */
function settle(profile: Profile, sync: ProfileSync, copy: Choices): Profile {
  if (sync.shared && sameChoices(profile, copy) && sameChoices(sync.base, copy)) return profile;
  return { ...profile, ...copy, sync: { owner: sync.owner, shared: true, base: copy } };
}

/**
 * The profile after reading the account's copy, which replaces it unless the
 * player changed something here that has not gone up. `asked` is the profile as
 * the read began: if a sync of another tab finished meanwhile, the copy may be
 * older than what that sync left here, and is ignored.
 */
export function applyProfileRead(profile: Profile, asked: Profile, copy: unknown): Profile {
  const { sync } = profile;
  if (!isObject(copy) || !sync || !sameSync(sync, asked.sync)) return profile;
  const theirs = parseChoices(copy);
  return hasUnsentChoices(profile) && !sameChoices(profile, theirs) ? profile : settle(profile, sync, theirs);
}

/**
 * What to send after reading the account's copy: a change made here, or, to an
 * account with no profile, the one of this device. Nothing goes to a server
 * from before profiles, which sends no copy at all (undefined).
 */
export function profileToSend(profile: Profile, copy: unknown): ProfilePush | null {
  if (copy === undefined || !profile.sync) return null;
  const changed = hasUnsentChoices(profile);
  const missing = copy === null && !sameChoices(profile, NO_CHOICES);
  if (!changed && !missing) return null;
  return { owner: profile.sync.owner, profile: choicesOf(profile), onlyIfNone: !changed };
}

/**
 * The profile after a push: `sent` is what went up and `copy` what the account
 * has now. A change made meanwhile stays, still to be sent.
 */
export function applyProfileSent(profile: Profile, sent: Profile, copy: unknown): Profile {
  const { sync } = profile;
  if (!sync || !sameSync(sync, sent.sync)) return profile;
  const theirs = parseChoices(copy);
  if (sameChoices(profile, sent)) return settle(profile, sync, theirs);
  return { ...profile, sync: { owner: sync.owner, shared: true, base: theirs } };
}
