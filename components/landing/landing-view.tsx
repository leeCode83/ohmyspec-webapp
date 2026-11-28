import { Nav } from "@/components/landing/nav";
import { Hero } from "@/components/landing/hero";
import { ToolSection } from "@/components/landing/tool-section";
import { ProcessSection } from "@/components/landing/process-section";
import { DrawingTableSection } from "@/components/landing/drawing-table-section";
import { CtaSection } from "@/components/landing/cta-section";
import { Footer } from "@/components/landing/footer";

/**
 * Marketing landing at "/" for everyone (spec §1). Markup moved verbatim
 * from the former app/page.tsx; the authenticated flag only changes the
 * nav CTA.
 */
export default function LandingView({
  authenticated = false,
}: {
  authenticated?: boolean;
}) {
  return (
    <>
      <Nav authenticated={authenticated} />
      <main>
        <Hero />
        <ToolSection />
        <ProcessSection />
        <DrawingTableSection />
        <CtaSection />
      </main>
      <Footer />
    </>
  );
}
