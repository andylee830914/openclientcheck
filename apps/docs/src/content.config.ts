import { defineCollection } from "astro:content";
// `z` re-exported from `astro:content` is deprecated; import it from
// `astro/zod` (the pattern nimbus-docs' own schema helpers document).
import { z } from "astro/zod";
import { docsCollection } from "@cloudflare/nimbus-docs/content";

export const collections = {
  docs: defineCollection(
    docsCollection({
      // One repository-owned source of truth. Maintainer notes are not indexed.
      base: "../../.generated-docs",
      schemaFields: {
        // Nimbus docs are agent-friendly by default. Set `audience: human`
        // to flag a page that's written primarily for human readers.
        audience: z.literal("human").optional(),
        // Search and social metadata can be more descriptive than the page heading.
        seoTitle: z.string().min(1).optional(),
        seoDescription: z.string().min(1).optional(),
      },
    }),
  ),
};
