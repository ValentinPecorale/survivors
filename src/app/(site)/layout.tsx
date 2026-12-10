import { Navbar } from "@/components/navbar"
import { Hero } from "@/components/hero/hero"
import { HomeFeed } from "@/components/home-feed"

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <>
    <main><div className="hero-scroll-track"><div className="hero-scroll-pin"><Hero /></div></div><HomeFeed /></main>
    <Navbar>{children}</Navbar>
  </>
}
