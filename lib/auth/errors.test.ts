import { describe, expect, it } from "vitest";
import { toUserMessage } from "./errors";

describe("toUserMessage", () => {
  it("passes whitelisted backend messages through verbatim", () => {
    expect(toUserMessage({ message: "This invite link is invalid or the workspace was deleted" })).toBe(
      "This invite link is invalid or the workspace was deleted",
    );
    expect(toUserMessage({ message: "This workspace is full (10 members max)" })).toBe(
      "This workspace is full (10 members max)",
    );
    expect(toUserMessage({ message: "You are already a member of this workspace" })).toBe(
      "You are already a member of this workspace",
    );
    expect(toUserMessage({ message: "The owner cannot leave or remove themselves" })).toBe(
      "The owner cannot leave or remove themselves",
    );
    expect(toUserMessage({ message: "Not authorized" })).toBe("Not authorized");
  });

  it("passes the create_workspace empty-name message through verbatim", () => {
    expect(toUserMessage({ message: "Workspace name cannot be empty" })).toBe(
      "Workspace name cannot be empty",
    );
  });

  it("maps CHECK violations by SQLSTATE to the friendly message", () => {
    // Raw Postgres check_violation messages are neither stable nor
    // user-facing; the workspace CRUD spec (2026-11-21) §3 maps 23514.
    expect(
      toUserMessage({
        code: "23514",
        message: 'new row for relation "workspaces" violates check constraint "workspace_name_valid"',
      }),
    ).toBe("Workspace name must be 1-60 characters");
  });

  it("maps the document title CHECK violation by constraint name", () => {
    // Document CRUD spec (2026-11-21) §7 row 1: once documents share
    // SQLSTATE 23514 with workspaces, the constraint name inside the raw
    // message disambiguates.
    expect(
      toUserMessage({
        code: "23514",
        message: 'new row for relation "documents" violates check constraint "documents_title_valid"',
      }),
    ).toBe("Document title must be 1-60 characters");
  });

  it("maps the imported content cap CHECK violation by constraint name", () => {
    // Document import spec (2026-11-28): imported extractions cap at
    // 4 MB of markdown; like the other document guards, the friendly
    // message keys on the constraint name inside the raw message.
    expect(
      toUserMessage({
        code: "23514",
        message:
          'new row for relation "documents" violates check constraint "documents_imported_content_cap"',
      }),
    ).toBe("Imported document text is too large (max 4 MB)");
  });

  it("hides unmappable CHECK violations behind the generic message", () => {
    // Document CRUD spec (2026-11-21) §7 row 2: other constraint
    // violations are dev bugs — generic message, technical details shown.
    expect(
      toUserMessage({
        code: "23514",
        message:
          'new row for relation "documents" violates check constraint "documents_source_consistent"',
      }),
    ).toBe("Something went wrong");
  });

  it("hides unexpected errors behind the generic message", () => {
    expect(toUserMessage({ message: "relation \"x\" does not exist" })).toBe("Something went wrong");
    expect(toUserMessage({ message: "" })).toBe("Something went wrong");
    expect(toUserMessage(null)).toBe("Something went wrong");
    expect(toUserMessage(undefined)).toBe("Something went wrong");
  });
});
