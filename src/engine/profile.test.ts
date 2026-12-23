import { describe, expect, it } from "vitest";
import {
  applyProfileRead,
  applyProfileSent,
  EMPTY_PROFILE,
  forgetProfileAccount,
  hasUnsentChoices,
  noteOffer,
  parseProfile,
  profileToSend,
  startProfileSync,
  type Choices,
  type Profile,
} from "./profile";

const NONE: Choices = { nickname: null, gender: "neutral", title: null };
const ana: Choices = { nickname: "Ana", gender: "f", title: "firstColour" };
const bia: Choices = { nickname: "Bia", gender: "neutral", title: null };

/** The accounts' profiles as the migration keeps them: one each, replaced whole. */
function fakeServer(profiles: Record<string, Choices> = {}) {
  const pushes: string[] = [];
  return {
    profiles,
    pushes,
    read: (owner: string): unknown => structuredClone(profiles[owner] ?? null),
    push(owner: string, profile: Choices, onlyIfNone: boolean): unknown {
      pushes.push(owner);
      if (!onlyIfNone || !profiles[owner]) profiles[owner] = structuredClone(profile);
      return structuredClone(profiles[owner]);
    },
  };
}
type Server = ReturnType<typeof fakeServer>;

/** A browser, with the steps of a sync as `account.ts` runs them. */
function device(profile: Profile = EMPTY_PROFILE) {
  const it = {
    profile,
    choose: (choices: Partial<Choices>) => void (it.profile = { ...it.profile, ...choices }),
    signIn: (owner: string) => void (it.profile = startProfileSync(it.profile, owner)),
    choices: (): Choices => ({ nickname: it.profile.nickname, gender: it.profile.gender, title: it.profile.title }),
    /** `reading` and `pushing` are what happens here while the server answers; `lost`, that the push gets no answer. */
    sync(server: Server, { reading = () => {}, pushing = () => {}, lost = false } = {}) {
      const asked = it.profile;
      const copy = server.read(asked.sync!.owner);
      reading();
      it.profile = applyProfileRead(it.profile, asked, copy);
      const push = profileToSend(it.profile, copy);
      if (!push) return;
      it.profile = noteOffer(it.profile, push);
      const sent = it.profile;
      const stored = server.push(push.owner, push.profile, push.onlyIfNone);
      pushing();
      if (lost) return;
      it.profile = applyProfileSent(it.profile, sent, stored);
    },
  };
  return it;
}

const saved = (choices: Choices): Profile => ({ ...choices, seen: null });

describe("signing in on a device", () => {
  it("gives an account with no profile the one of the device", () => {
    const server = fakeServer();
    const phone = device(saved(ana));
    phone.signIn("1");
    phone.sync(server);
    expect(server.profiles["1"]).toEqual(ana);
    expect(phone.choices()).toEqual(ana);
  });

  it("brings the account's profile whole over the device's", () => {
    const server = fakeServer({ "1": bia });
    const phone = device(saved(ana));
    phone.signIn("1");
    phone.sync(server);
    expect(phone.choices()).toEqual(bia);
    expect(server.pushes).toEqual([]);
  });

  it("keeps the account's profile when another device gave it one at the same moment", () => {
    const server = fakeServer();
    const phone = device(saved(ana));
    phone.signIn("1");
    phone.sync(server, { reading: () => void (server.profiles["1"] = bia) });
    expect(server.profiles["1"]).toEqual(bia);
    expect(phone.choices()).toEqual(bia);
  });

  it("sends nothing when neither has a profile", () => {
    const server = fakeServer();
    const phone = device();
    phone.signIn("1");
    phone.sync(server);
    expect(server.pushes).toEqual([]);
  });

  it("brings the account's profile whole even over a choice made before it was read", () => {
    const server = fakeServer({ "1": ana });
    const phone = device();
    phone.signIn("1");
    phone.choose({ gender: "m" });
    phone.sync(server, { reading: () => phone.choose({ nickname: "Lia" }) });
    expect(phone.choices()).toEqual(ana);
    expect(server.profiles["1"]).toEqual(ana);
    expect(server.pushes).toEqual([]);
  });

  it("takes a later choice as newer once the account was seen to have no profile", () => {
    const server = fakeServer();
    const phone = device();
    phone.signIn("1");
    phone.sync(server);
    phone.choose({ nickname: "Lia" });
    server.profiles["1"] = ana;
    phone.sync(server);
    expect(server.profiles["1"]).toEqual({ ...NONE, nickname: "Lia" });
  });
});

describe("an offer that got no answer", () => {
  function offered() {
    const server = fakeServer();
    const phone = device(saved(ana));
    phone.signIn("1");
    phone.sync(server, { lost: true });
    phone.profile = parseProfile(JSON.parse(JSON.stringify(phone.profile)));
    return { server, phone };
  }

  it("is not made to another account, which may not be the same person's", () => {
    const { server, phone } = offered();
    phone.signIn("2");
    phone.sync(server);
    expect(phone.choices()).toEqual(NONE);
    expect(server.profiles).toEqual({ "1": ana });
  });

  it("is not made to another account either when it answered a choice made later", () => {
    const server = fakeServer();
    const phone = device();
    phone.signIn("1");
    phone.sync(server);
    phone.choose(ana);
    phone.sync(server, { lost: true });
    phone.signIn("2");
    phone.sync(server);
    expect(server.profiles).toEqual({ "1": ana });
  });

  it("settles on the next read, without going up again", () => {
    const { server, phone } = offered();
    phone.sync(server);
    expect(phone.choices()).toEqual(ana);
    expect(hasUnsentChoices(phone.profile)).toBe(false);
    expect(server.pushes).toEqual(["1"]);
  });

  it("is made again if it never arrived, and again only to an account with none", () => {
    const { server, phone } = offered();
    delete server.profiles["1"];
    phone.sync(server, { reading: () => void (server.profiles["1"] = bia) });
    expect(server.profiles["1"]).toEqual(bia);
    expect(phone.choices()).toEqual(bia);
  });

  it("gives way to the profile another device gave the account meanwhile", () => {
    const { server, phone } = offered();
    server.profiles["1"] = bia;
    phone.sync(server);
    expect(phone.choices()).toEqual(bia);
    expect(server.pushes).toEqual(["1"]);
  });

  it("does not cost the player a change made after it", () => {
    const { server, phone } = offered();
    phone.choose({ nickname: "Aninha" });
    phone.sync(server);
    expect(server.profiles["1"]).toEqual({ ...ana, nickname: "Aninha" });
    expect(phone.profile.nickname).toBe("Aninha");
  });

  it.each(["before", "after"])("does not cost a nickname taken away, sent %s the account was seen to have no profile", (when) => {
    const server = fakeServer();
    const phone = device();
    phone.signIn("1");
    if (when === "after") phone.sync(server);
    phone.choose(bia);
    phone.sync(server, { lost: true });
    phone.choose({ nickname: null });
    phone.sync(server);
    expect(phone.choices()).toEqual(NONE);
    expect(server.profiles["1"]).toEqual(NONE);
  });

  it("does not cost it even when it arrives after the next read", () => {
    const { server, phone } = offered();
    delete server.profiles["1"];
    phone.choose({ nickname: "Aninha" });
    phone.sync(server, { reading: () => void (server.profiles["1"] = ana) });
    expect(phone.profile.nickname).toBe("Aninha");
    phone.sync(server);
    expect(server.profiles["1"]).toEqual({ ...ana, nickname: "Aninha" });
  });

  it("is not waiting to be sent, unlike a change made after it", () => {
    const { phone } = offered();
    expect(hasUnsentChoices(phone.profile)).toBe(false);
    phone.choose({ nickname: "Aninha" });
    expect(hasUnsentChoices(phone.profile)).toBe(true);
  });
});

describe("an account on two devices", () => {
  function pair(profile = ana) {
    const server = fakeServer({ "1": profile });
    const [phone, laptop] = [device(), device()];
    for (const it of [phone, laptop]) {
      it.signIn("1");
      it.sync(server);
    }
    return { server, phone, laptop };
  }

  it("shows on one what the other changed, once", () => {
    const { server, phone, laptop } = pair();
    phone.choose({ nickname: "Bia" });
    phone.sync(server);
    laptop.sync(server);
    expect(laptop.choices()).toEqual({ ...ana, nickname: "Bia" });
    const before = laptop.profile;
    laptop.sync(server);
    phone.sync(server);
    expect(laptop.profile).toBe(before);
    expect(server.pushes).toEqual(["1"]);
  });

  it("carries a nickname taken away", () => {
    const { server, phone, laptop } = pair(bia);
    phone.choose({ nickname: null });
    phone.sync(server);
    laptop.sync(server);
    expect(laptop.choices()).toEqual(NONE);
  });

  it("sends a change made offline, over whatever arrived before it, whole", () => {
    const { server, phone, laptop } = pair();
    laptop.choose({ gender: "m" });
    phone.choose({ nickname: "Bia" });
    phone.sync(server);
    laptop.sync(server);
    expect(server.profiles["1"]).toEqual({ ...ana, gender: "m" });
    phone.sync(server);
    expect(phone.choices()).toEqual({ ...ana, gender: "m" });
  });

  it("does not bring an older copy over a change made while it was read", () => {
    const { server, phone, laptop } = pair();
    phone.choose({ nickname: "Bia" });
    phone.sync(server);
    laptop.sync(server, { reading: () => laptop.choose({ nickname: "Lia" }) });
    expect(server.profiles["1"].nickname).toBe("Lia");
    expect(laptop.profile.nickname).toBe("Lia");
  });

  it("sends in the next sync a change made while another was on the way", () => {
    const { server, phone } = pair();
    phone.choose({ nickname: "Bia" });
    phone.sync(server, { pushing: () => phone.choose({ nickname: "Lia" }) });
    expect(phone.profile.nickname).toBe("Lia");
    expect(hasUnsentChoices(phone.profile)).toBe(true);
    phone.sync(server);
    expect(server.profiles["1"].nickname).toBe("Lia");
    expect(hasUnsentChoices(phone.profile)).toBe(false);
  });

  it("sends the first choice again when the player went back to it while another was on the way", () => {
    const { server, phone } = pair();
    phone.choose({ nickname: "Bia" });
    phone.sync(server, { pushing: () => phone.choose({ nickname: "Ana" }) });
    expect(hasUnsentChoices(phone.profile)).toBe(true);
    phone.sync(server);
    expect(server.profiles["1"]).toEqual(ana);
  });

  it("does not send what the account already has", () => {
    const { server, phone, laptop } = pair();
    phone.choose({ nickname: "Bia" });
    laptop.choose({ nickname: "Bia" });
    phone.sync(server);
    laptop.sync(server);
    expect(server.pushes).toEqual(["1"]);
    expect(hasUnsentChoices(laptop.profile)).toBe(false);
  });

  it("gives the profile back to an account that lost it", () => {
    const { server, phone } = pair();
    delete server.profiles["1"];
    phone.sync(server);
    expect(server.profiles["1"]).toEqual(ana);
  });
});

it("ignores a copy read before another tab finished sending a newer one", () => {
  const asked: Profile = { ...saved(bia), sync: { owner: "1", copy: ana, offered: [] } };
  const sent: Profile = { ...saved(bia), sync: { owner: "1", copy: bia, offered: [] } };
  expect(applyProfileRead(sent, asked, ana)).toBe(sent);
});

describe("changing account on the same browser", () => {
  function signedOutOf(owner: string) {
    const server = fakeServer({ [owner]: ana });
    const browser = device({ ...EMPTY_PROFILE, seen: { titles: ["firstColour"], level: 2 } });
    browser.signIn(owner);
    browser.sync(server);
    return { server, browser };
  }

  it("leaves the profile with the account it is from, and what was seen with the device", () => {
    const { server, browser } = signedOutOf("1");
    browser.signIn("2");
    browser.sync(server);
    expect(browser.choices()).toEqual(NONE);
    expect(browser.profile.seen).toEqual({ titles: ["firstColour"], level: 2 });
    expect(server.profiles).toEqual({ "1": ana });
  });

  it("does not hand it over for having been changed since, either", () => {
    const { server, browser } = signedOutOf("1");
    browser.choose({ nickname: "Aninha" });
    browser.signIn("2");
    browser.sync(server);
    expect(browser.choices()).toEqual(NONE);
    expect(server.profiles).toEqual({ "1": ana });
  });

  it("sends a change made signed out once the same account is back", () => {
    const { server, browser } = signedOutOf("1");
    browser.choose({ nickname: "Aninha" });
    browser.signIn("1");
    browser.sync(server);
    expect(server.profiles["1"].nickname).toBe("Aninha");
  });

  it("hands over a profile that never reached the last account", () => {
    const server = fakeServer();
    const browser = device(saved(ana));
    browser.signIn("1");
    browser.signIn("2");
    browser.sync(server);
    expect(server.profiles).toEqual({ "2": ana });
  });

  it("hands over the profile of an erased account", () => {
    const { browser } = signedOutOf("1");
    const server = fakeServer();
    browser.profile = forgetProfileAccount(browser.profile);
    expect(browser.choices()).toEqual(ana);
    browser.signIn("2");
    browser.sync(server);
    expect(server.profiles).toEqual({ "2": ana });
  });

  it("drops the answer to a sync of the account that was here before", () => {
    const { browser } = signedOutOf("1");
    const before = browser.profile;
    browser.signIn("2");
    const now = browser.profile;
    expect(applyProfileRead(now, before, bia)).toBe(now);
    expect(applyProfileSent(now, before, bia)).toBe(now);
  });
});

it("sends nothing to a server from before profiles, and keeps what is here", () => {
  const phone = device(saved(ana));
  phone.signIn("1");
  phone.choose({ nickname: "Bia" });
  expect(applyProfileRead(phone.profile, phone.profile, undefined)).toBe(phone.profile);
  expect(profileToSend(phone.profile, undefined)).toBeNull();
});

it("keeps a title only a newer version knows, and sends it back with the next change", () => {
  const newer = { ...ana, title: "moonwalker:2030" };
  const server = fakeServer({ "1": newer });
  const phone = device();
  phone.signIn("1");
  phone.sync(server);
  phone.sync(server);
  expect(server.pushes).toEqual([]);
  phone.profile = parseProfile(JSON.parse(JSON.stringify(phone.profile)));
  phone.choose({ nickname: "Bia" });
  phone.sync(server);
  expect(server.profiles["1"]).toEqual({ ...newer, nickname: "Bia" });
});

it("reads a malformed copy as the default, without sending it back", () => {
  const phone = device();
  phone.signIn("1");
  phone.profile = applyProfileRead(phone.profile, phone.profile, { nickname: 3, gender: "x", title: "no spaces allowed" });
  expect(phone.choices()).toEqual(NONE);
  expect(hasUnsentChoices(phone.profile)).toBe(false);
});

describe("parseProfile", () => {
  it.each([undefined, null, bia])("reads back what was saved, with the account's copy as %j", (copy) => {
    const profile: Profile = {
      ...ana,
      seen: { titles: ["firstColour"], level: 3 },
      sync: { owner: "1", copy, offered: [ana] },
    };
    expect(parseProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
  });

  it("reads a save from before accounts kept the profile", () => {
    const profile = parseProfile({ nickname: "Ana", gender: "f", title: null, seen: null });
    expect(profile).toEqual({ nickname: "Ana", gender: "f", title: null, seen: null });
  });

  it.each([null, 3, "x", []])("reads %j as an empty profile", (raw) => expect(parseProfile(raw)).toEqual(EMPTY_PROFILE));

  it.each([null, { owner: 1, offered: [] }, { owner: "1" }, { owner: "1", copy: "Bia", offered: [] }])(
    "drops a malformed sync state (%j)",
    (sync) => expect(parseProfile({ ...ana, sync }).sync).toBeUndefined(),
  );
});
