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
  /**
   * The account's copy as last read or written here: null if it had none, absent before the first
   * read. Whatever differs from it was chosen here since.
   */
  copy?: Choices | null;
  /** Sent while the account had no copy known here, with no answer yet: any of them may be its copy by now. */
  offered: Choices[];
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
  if (isObject(sync) && typeof sync.owner === "string" && Array.isArray(sync.offered) && typeof (sync.copy ?? {}) === "object") {
    const copy = isObject(sync.copy) ? parseChoices(sync.copy) : (sync.copy as null | undefined);
    profile.sync = { owner: sync.owner, copy, offered: sync.offered.map(parseChoices) };
  }
  return profile;
}

const choicesOf = ({ nickname, gender, title }: Choices): Choices => ({ nickname, gender, title });

const sameChoices = (a: Choices, b: Choices) =>
  a.nickname === b.nickname && a.gender === b.gender && a.title === b.title;

const includes = (list: readonly Choices[], choices: Choices) => list.some((c) => sameChoices(c, choices));

/** True when the profile differs from the account's copy, as far as this device knows it. */
const differs = (profile: Profile, sync: ProfileSync) => !sameChoices(profile, sync.copy ?? NO_CHOICES);

/** True when the player chose something here that was not sent yet. What was sent without an answer has its retry coming. */
export const hasUnsentChoices = (profile: Profile) =>
  profile.sync !== undefined && differs(profile, profile.sync) && !includes(profile.sync.offered, profile);

/**
 * The profile as `owner` signs in. One that no account may hold is adopted;
 * one that is, or may be, another account's stays with it, and the player
 * starts blank.
 */
export function startProfileSync(profile: Profile, owner: string): Profile {
  const { sync } = profile;
  if (sync?.owner === owner) return profile;
  const theirs = Boolean(sync?.copy || sync?.offered.length);
  return { ...profile, ...(theirs && NO_CHOICES), sync: { owner, offered: [] } };
}

/** The profile of an erased account, free for the next one to adopt. */
export function forgetProfileAccount(profile: Profile): Profile {
  return profile.sync ? { ...profile, sync: undefined } : profile;
}

/** The profile as it is, now that the account's copy is known. */
const keep = (profile: Profile, owner: string, copy: Choices): Profile => ({ ...profile, sync: { owner, copy, offered: [] } });

/** The profile equal to the account's copy. The same object if it already was. */
function take(profile: Profile, { owner, copy: known, offered }: ProfileSync, copy: Choices): Profile {
  if (known && !offered.length && sameChoices(known, copy) && sameChoices(profile, copy)) return profile;
  return keep({ ...profile, ...copy }, owner, copy);
}

/** True when no sync of this browser learned the account's copy since the profile was `before`. */
function knowsNoMore({ sync: now }: Profile, { sync: then }: Profile): boolean {
  if (now?.owner !== then?.owner) return false;
  return now?.copy && then?.copy ? sameChoices(now.copy, then.copy) : now?.copy === then?.copy;
}

/**
 * The profile after reading the account's copy. The first one a device reads
 * replaces the profile whole, whatever was chosen here before; a later one,
 * unless the player chose something here since the last. A copy that went up
 * from here never undoes what was chosen after it. `asked` is the profile as
 * the read began: if a sync of another tab finished meanwhile, the copy may be
 * older than what that sync left here, and is ignored.
 */
export function applyProfileRead(profile: Profile, asked: Profile, copy: unknown): Profile {
  const { sync } = profile;
  if (copy === undefined || !sync || !knowsNoMore(profile, asked)) return profile;
  const first = sync.copy === undefined;
  if (copy === null) {
    // With something to offer, the account's answer to the offer is what settles the first read.
    return first && !differs(profile, sync) ? { ...profile, sync: { ...sync, copy: null } } : profile;
  }
  const theirs = parseChoices(copy);
  if (includes(sync.offered, theirs)) return keep(profile, sync.owner, theirs);
  const chosenSince = !first && differs(profile, sync) && !sameChoices(profile, theirs);
  return chosenSince ? profile : take(profile, sync, theirs);
}

/**
 * What to send after reading the account's copy: a choice made here since the
 * last one, or, to an account with no profile, the one of this device. Nothing
 * goes to a server from before profiles, which sends no copy at all (undefined).
 */
export function profileToSend(profile: Profile, copy: unknown): ProfilePush | null {
  const { sync } = profile;
  if (copy === undefined || !sync) return null;
  const changed = differs(profile, sync);
  const missing = copy === null && !sameChoices(profile, NO_CHOICES);
  if (!changed && !missing) return null;
  return { owner: sync.owner, profile: choicesOf(profile), onlyIfNone: !changed || sync.copy === undefined };
}

/**
 * The profile with a push noted in it, to be saved before the push goes: the
 * answer may never come, and from then on the account may hold the profile.
 */
export function noteOffer(profile: Profile, { owner, profile: choices }: ProfilePush): Profile {
  const { sync } = profile;
  // A profile whose account's copy is known is that account's already.
  if (sync?.owner !== owner || sync.copy || includes(sync.offered, choices)) return profile;
  return { ...profile, sync: { ...sync, offered: [...sync.offered, choices] } };
}

/**
 * The profile after a push: `sent` is the profile that went up and `copy` what
 * the account has now. A choice made meanwhile stays, still to be sent, unless
 * the account turned an offer down for a profile this device had not read.
 */
export function applyProfileSent(profile: Profile, sent: Profile, copy: unknown): Profile {
  const { sync } = profile;
  if (!sync || !knowsNoMore(profile, sent)) return profile;
  const theirs = parseChoices(copy);
  if (includes(sync.offered, theirs)) return keep(profile, sync.owner, theirs);
  const turnedDown = sync.copy === undefined;
  return turnedDown || sameChoices(profile, sent) ? take(profile, sync, theirs) : keep(profile, sync.owner, theirs);
}
