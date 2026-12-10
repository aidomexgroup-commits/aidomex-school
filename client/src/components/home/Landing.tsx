import HomeNav from "./HomeNav";
import Hero from "./Hero";
import Introduction from "./Introduction";
import Pillars from "./Pillars";
import Roles from "./Roles";
import Modules from "./Modules";
import CurriculumSection from "./CurriculumSection";
import MultiSchool from "./MultiSchool";
import ParentsSection from "./ParentsSection";
import FinanceSection from "./FinanceSection";
import SecuritySection from "./SecuritySection";
import PricingSection from "./PricingSection";
import Faq from "./Faq";
import FinalCta from "./FinalCta";
import SiteFooter from "./SiteFooter";

export default function Landing() {
  return (
    <div className="bg-muted">
      <HomeNav />
      <Hero />
      <Introduction />
      <Pillars />
      <Roles />
      <Modules />
      <CurriculumSection />
      <MultiSchool />
      <ParentsSection />
      <FinanceSection />
      <SecuritySection />
      <PricingSection />
      <Faq />
      <FinalCta />
      <SiteFooter />
    </div>
  );
}
