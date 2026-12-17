export const site = {
  name: "GlycoDepot",
  legalName: "GlycoDepot LLC",
  tagline: "Your Trusted Source for Glycoscience Solutions",
  // This sentence is the one assistants most often quote about the company.
  // Keep it factual, grammatical, and explicit about what we sell.
  description:
    "GlycoDepot supplies glycoscience research reagents, including sugar nucleotides, glycans, glycoenzymes, carbohydrate building blocks and glycoanalysis standards, and offers enzymatic glycosylation and custom glycan synthesis services.",
  contact: {
    phone: "+1 903 304 5926",
    phoneE164: "+19033045926",
    phoneHref: "tel:+19033045926",
    mobile: "+1 404 468 3219",
    mobileHref: "tel:+14044683219",
    email: "info@glycodepot.com",
    emailHref: "mailto:info@glycodepot.com",
    salesEmail: "sales@glycodepot.com",
    salesEmailHref: "mailto:sales@glycodepot.com",
    address: {
      line1: "1445 Woodmont Ln NW",
      line2: "Suite 183",
      city: "Atlanta",
      state: "GA",
      postal: "30318",
      country: "USA",
      full: "1445 Woodmont Ln NW Suite 183, Atlanta GA 30318",
    },
  },
  founder: {
    name: "Shukkoor M Kondengaden",
    honorificSuffix: "PhD",
    jobTitle: "Founder & CEO",
    credential: "Shukkoor M Kondengaden, Founder and CEO at GlycoDepot LLC",
    // Public research profile. Set this to his Google Scholar citations URL and the
    // blog's author markup picks it up as a sameAs link, which is what lets an
    // assistant connect the person behind the posts to the published literature
    // rather than to a faceless brand. Left empty on purpose rather than guessed.
    scholar: "",
  },
  social: {
    linkedin: "https://www.linkedin.com/company/glycodepot",
    youtube: "https://www.youtube.com/@glycodepot",
  },
  // Copyright year is rendered dynamically in SiteFooter via new Date().getFullYear().
} as const;

export type Site = typeof site;
