import HomeNav from "../components/home/HomeNav";
import Hero from "../components/home/Hero";
import Introduction from "../components/home/Introduction";
import CapabilitiesSection from "../components/home/CapabilitiesSection";
import InstitutionsSection from "../components/home/InstitutionsSection";
import AdvantagesSection from "../components/home/AdvantagesSection";
import PricingSection from "../components/home/PricingSection";
import EducationDiscovery from "../components/home/EducationDiscovery";
import PublicAccessSection from "../components/home/PublicAccessSection";
import FinalCta from "../components/home/FinalCta";
import SiteFooter from "../components/home/SiteFooter";

export default function Landing() {
  return (
    <div className="bg-muted">
      <HomeNav />
      <Hero />
      <Introduction />
      <CapabilitiesSection />
      <InstitutionsSection />
      <AdvantagesSection />
      <PricingSection />
      <EducationDiscovery />
      <PublicAccessSection />
      <FinalCta />
      <SiteFooter />
    </div>
  );
}