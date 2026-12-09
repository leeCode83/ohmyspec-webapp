// Minimal ambient types: @types/turndown-plugin-gfm does not exist on npm
// (verified 2026-11-28). Only the composite `gfm` plugin is used by the
// docx extractor.
declare module "turndown-plugin-gfm" {
  import type TurndownService from "turndown";

  export const gfm: (service: TurndownService) => void;
  export const tables: (service: TurndownService) => void;
  export const strikethrough: (service: TurndownService) => void;
  export const taskListItems: (service: TurndownService) => void;
}
