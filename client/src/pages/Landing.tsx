import HomeNav from "../components/home/HomeNav";
import Hero from "../components/home/Hero";
import Introduction from "../components/home/Introduction";
import Pillars from "../components/home/Pillars";
import Roles from "../components/home/Roles";
import Modules from "../components/home/Modules";
import CurriculumSection from "../components/home/CurriculumSection";
import MultiSchool from "../components/home/MultiSchool";
import ParentsSection from "../components/home/ParentsSection";
import FinanceSection from "../components/home/FinanceSection";
import SecuritySection from "../components/home/SecuritySection";
import PricingSection from "../components/home/PricingSection";
import Faq from "../components/home/Faq";
import FinalCta from "../components/home/FinalCta";
import SiteFooter from "../components/home/SiteFooter";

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
