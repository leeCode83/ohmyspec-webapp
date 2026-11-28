import { beforeEach, describe, expect, it, vi } from "vitest";
import { callFor, mockServerClient } from "@/lib/test/postgrest-mock";
import { getProfileName } from "./profile";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getProfileName", () => {
  it("returns the caller's profile display name", async () => {
    const { builder } = mockServerClient({ id: "user-1" }, {
      data: { name: "Arsitek Utama" },
      error: null,
    });

    expect(await getProfileName()).toBe("Arsitek Utama");
    expect(builder.calls.map((c) => c.method)).toEqual([
      "from",
      "select",
      "eq",
      "limit",
      "maybeSingle",
    ]);
    expect(callFor(builder, "from").args).toEqual(["profiles"]);
    expect(callFor(builder, "select").args).toEqual(["name"]);
    expect(callFor(builder, "eq").args).toEqual(["id", "user-1"]);
    expect(callFor(builder, "limit").args).toEqual([1]);
  });

  it("degrades to an empty string when the profile row is missing", async () => {
    mockServerClient({ id: "user-1" }, { data: null, error: null });

    expect(await getProfileName()).toBe("");
  });

  it("degrades to an empty string without touching the DB when logged out (defensive)", async () => {
    const { client } = mockServerClient(null, { data: null, error: null });

    expect(await getProfileName()).toBe("");
    expect(client.from).not.toHaveBeenCalled();
  });

  it("throws the supabase error instead of swallowing it", async () => {
    mockServerClient({ id: "user-1" }, {
      data: null,
      error: { message: 'relation "profiles" does not exist' },
    });

    await expect(getProfileName()).rejects.toEqual({
      message: 'relation "profiles" does not exist',
    });
  });
});
