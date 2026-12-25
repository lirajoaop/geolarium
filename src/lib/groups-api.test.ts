import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONTENT } from "@/content";

const account = vi.hoisted(() => ({
  accessToken: vi.fn(async () => "token"),
  isSignedIn: () => true,
  refreshedAccessToken: vi.fn(async () => null),
  SessionUnreachable: class extends Error {},
  syncNow: vi.fn(async () => {}),
  watchAccount: () => () => false,
}));
vi.mock("./account", () => account);

const group = { id: "g1", name: "Amigos", code: "ABCD2345", members: 1, owner: true };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const server = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal("fetch", server));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  server.mockReset();
});

const { codeIn, failureOf, groupsApi } = await import("./groups-api");

it("sends a nickname just chosen and enters the group again", async () => {
  server.mockResolvedValueOnce(reply(409, { error: "no_nickname" })).mockResolvedValueOnce(reply(200, group));
  await expect(groupsApi.join("ABCD2345")).resolves.toEqual(group);
  expect(account.syncNow).toHaveBeenCalledOnce();
  expect(server).toHaveBeenCalledTimes(2);
});

it("gives up when the nickname does not get there", async () => {
  server.mockImplementation(async () => reply(409, { error: "no_nickname" }));
  expect(failureOf(await groupsApi.create("Amigos").catch((e: unknown) => e))).toBe("no_nickname");
  expect(server).toHaveBeenCalledTimes(2);
});

it("says why the server refused, without trying again", async () => {
  server.mockResolvedValueOnce(reply(409, { error: "group_full" }));
  expect(failureOf(await groupsApi.join("ABCD2345").catch((e: unknown) => e))).toBe("group_full");
  expect(account.syncNow).not.toHaveBeenCalled();
  expect(server).toHaveBeenCalledOnce();
});

it("takes the empty answer to leaving a group", async () => {
  server.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(groupsApi.leave("g1")).resolves.toBeUndefined();
});

it("finds the code in a pasted link", () => {
  expect(codeIn(" ABCD-2345 ")).toBe("ABCD-2345");
  expect(codeIn("https://geolarium.vercel.app/grupo/ABCD2345")).toBe("ABCD2345");
  expect(codeIn("https://geolarium.vercel.app/en/group/ABCD2345/?utm=x#top")).toBe("ABCD2345");
  expect(codeIn("  ")).toBe("");
});

it("finds the code in the whole message of an invite, whatever the group's name", () => {
  for (const name of ["Amigos", "Quem sabe?", "Turma #1", "100% Brasil", "A/B"]) {
    expect(codeIn(CONTENT.pt.groups.inviteText(name, "https://geolarium.vercel.app/grupo/ABCD2345"))).toBe("ABCD2345");
    expect(codeIn(CONTENT.en.groups.inviteText(name, "https://geolarium.vercel.app/en/group/ABCD2345"))).toBe("ABCD2345");
  }
});

it("reads a code as the address bar writes it", () => {
  expect(codeIn("ABCD%202345")).toBe("ABCD 2345");
  expect(codeIn("ABCD%2")).toBe("ABCD%2");
});
