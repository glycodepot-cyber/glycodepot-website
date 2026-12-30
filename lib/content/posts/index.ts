import type { BlogPost } from "../blog";
import { antibodyGlycanProfiling } from "./antibody-glycan-profiling";
import { sialylLewisX } from "./sialyl-lewis-x";
import { hmoFucosyllactose } from "./2-fucosyllactose-vs-3-fucosyllactose";
import { sialicAcidDonor } from "./sialic-acid-donor";
import { sialylation } from "./sialylation";
import { whatIsAGlycan } from "./what-is-a-glycan";

/**
 * Posts published on the site, newest first.
 *
 * Each article lives in its own file so a long one does not make blog.ts
 * unreadable. Adding a post here is what puts it live: a file that is written
 * but not listed stays out of the build, which is how drafts are held back.
 */
export const publishedPosts: BlogPost[] = [
  sialylLewisX,
  hmoFucosyllactose,
  sialicAcidDonor,
  sialylation,
  whatIsAGlycan,
  antibodyGlycanProfiling,
];
