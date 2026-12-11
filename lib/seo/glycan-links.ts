import type { Product } from "../cart/types";

/**
 * Outbound links from a glycan listing to the public structure databases.
 *
 * A glycan is not identified by a CAS number the way a small molecule is: the
 * identifier that resolves everywhere is the GlyTouCan accession. We hold it in
 * the listing's `GlyTouCan` attribute, so a page can point a reader at the
 * structure record itself, and at the two databases that index the same
 * accession with experimental context (GlyGen: glycoproteomics evidence;
 * GlyCosmos: enzymes, reactions and literature).
 *
 * No network call and no lookup table: the URL is the accession. A listing
 * without a well-formed accession gets no links, never a guessed one.
 */

export interface StructureLink {
  label: string;
  url: string;
}

/** GlyTouCan accessions are five digits and two upper-case letters. */
const ACCESSION = /^G\d{5}[A-Z]{2}$/;

export function glycanAccession(product: Product): string | null {
  const raw = product.attributes?.GlyTouCan?.trim().toUpperCase();
  return raw && ACCESSION.test(raw) ? raw : null;
}

/** The structure records for this product, or an empty list. */
export function structureLinks(product: Product): StructureLink[] {
  const gtc = glycanAccession(product);
  if (!gtc) return [];
  return [
    {
      label: `GlyTouCan ${gtc}: structure and sequence`,
      url: `https://glytoucan.org/Structures/Glycans/${gtc}`,
    },
    {
      label: `GlyGen ${gtc}: glycan record and site evidence`,
      url: `https://glygen.org/glycan/${gtc}`,
    },
    {
      label: `GlyCosmos ${gtc}: enzymes, reactions and literature`,
      url: `https://glycosmos.org/glycans/${gtc}`,
    },
  ];
}

/** The same links as bare URLs, for schema.org `sameAs`. */
export const structureUrls = (product: Product): string[] =>
  structureLinks(product).map((link) => link.url);
