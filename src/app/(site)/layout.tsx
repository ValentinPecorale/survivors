import { Navbar } from "@/components/navbar"
import { Hero } from "@/components/hero/hero"
import { HomeFeed } from "@/components/home-feed"
import { SiteShell } from "@/components/site-shell"

// The homepage lives in the persistent layout (SiteShell hides it on project pages), so route changes keep the hero alive.
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <>
    <SiteShell home={<><div className="hero-scroll-track"><div className="hero-scroll-pin"><Hero /></div></div><HomeFeed /></>}>{children}</SiteShell>
    <Navbar />
  </>
}
