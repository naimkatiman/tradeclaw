import { Navbar } from "./components/navbar";
import { ProofHero } from "../components/landing/proof-hero";
import { ExploreStrip } from "../components/landing/explore-strip";

export const revalidate = 60;

/**
 * Layer 1 (DESIGN.md Layering): one idea, one action, zero interruptions.
 * The finding is the page: the cost equation and its running total are the
 * picture, and the ExploreStrip is the single doorway to everything deeper. Product density and floating chrome live on layer-2 routes.
 */
export default function Home() {
  return (
    <>
      <Navbar variant="minimal" />
      <main className="pt-16">
        <ProofHero />
        <ExploreStrip />
      </main>
    </>
  );
}
