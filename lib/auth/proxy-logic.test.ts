import { describe, expect, it } from "vitest";
import { resolveAuthRedirect } from "./proxy-logic";

describe("resolveAuthRedirect", () => {
  it("lets anonymous visitors see the landing at /", () => {
    expect(resolveAuthRedirect("/", false)).toBeNull();
  });

  it("bounces authenticated users from auth pages to /dashboard", () => {
    expect(resolveAuthRedirect("/auth/login", true)).toBe("/dashboard");
    expect(resolveAuthRedirect("/auth/signup", true)).toBe("/dashboard");
  });

  it("keeps anonymous users on auth pages", () => {
    expect(resolveAuthRedirect("/auth/login", false)).toBeNull();
  });

  it("bounces anonymous users from gated routes with a next param", () => {
    expect(resolveAuthRedirect("/w/abc-123", false)).toBe(
      "/auth/login?next=%2Fw%2Fabc-123",
    );
  });

  it("gates the dashboard and document pages for anonymous users", () => {
    expect(resolveAuthRedirect("/dashboard", false)).toBe(
      "/auth/login?next=%2Fdashboard",
    );
    expect(resolveAuthRedirect("/d/doc-9", false)).toBe(
      "/auth/login?next=%2Fd%2Fdoc-9",
    );
  });

  it("lets the join page through in both states", () => {
    expect(resolveAuthRedirect("/join/CODE123", false)).toBeNull();
    expect(resolveAuthRedirect("/join/CODE123", true)).toBeNull();
  });

  it("lets the removed onboarding route through in both states", () => {
    expect(resolveAuthRedirect("/onboarding", false)).toBeNull();
    expect(resolveAuthRedirect("/onboarding", true)).toBeNull();
  });

  it("never redirects authenticated users elsewhere", () => {
    expect(resolveAuthRedirect("/w/abc", true)).toBeNull();
    expect(resolveAuthRedirect("/dashboard", true)).toBeNull();
    expect(resolveAuthRedirect("/d/doc-9", true)).toBeNull();
  });
});
