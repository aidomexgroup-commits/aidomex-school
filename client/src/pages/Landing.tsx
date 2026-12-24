import HomeNav from "../components/home/HomeNav";
import Hero from "../components/home/Hero";
import EducationDiscovery from "../components/home/EducationDiscovery";
import PublicAccessSection from "../components/home/PublicAccessSection";
import PricingSection from "../components/home/PricingSection";
import FinalCta from "../components/home/FinalCta";
import SiteFooter from "../components/home/SiteFooter";

export default function Landing() {
  return (
    <div className="bg-surface">
      <HomeNav />
      <Hero />
      <EducationDiscovery />
      <PublicAccessSection />
      <PricingSection />
      <FinalCta />
      <SiteFooter />
    </div>
  );
}
