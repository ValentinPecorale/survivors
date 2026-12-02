/**
 * The Services page under its opening screen (Figma 391:533 and 392:580): one screen for every two services, side by
 * side. Each is its picture, filling whatever height the copy leaves, then the sentence in grey and the name in white.
 * A service with a video draws it with the About page's dot-matrix shader; without one it shows its still.
 * The whole card is the way to the service's own page (service-detail.tsx): one link, stretched over it.
 * Text and pictures arrive with the page's own reveal (layer-reveal.ts) as they scroll into view.
 */
import Link from "next/link"
import { DotVideo } from "./dot-video"

export type ServiceCard = { slug: string; title: string; text: string; image: string; video?: string }

export function ServicesGrid({ services }: { services: readonly ServiceCard[] }) {
  const screens = Array.from({ length: Math.ceil(services.length / 2) }, (_, i) => services.slice(i * 2, i * 2 + 2))
  return <>
    {screens.map((pair, i) => (
      <section key={i} className="services-screen" aria-label={pair.map(service => service.title).join(" and ")}>
        {pair.map(service => (
          <article key={service.slug} className="service" data-return={service.slug}>
            <div className="service-art">
              {service.video
                ? <DotVideo src={service.video} label={`${service.title} video`} running />
                // The still is dots on a transparent ground: re-encoding it would blur them.
                // eslint-disable-next-line @next/next/no-img-element
                : service.image && <img src={service.image} alt="" loading="lazy" decoding="async" />}
            </div>
            <p className="service-text">{service.text}</p>
            <h2 className="service-title" data-reveal-on-sight>
              <Link href={`/services/${service.slug}`} scroll={false} onNavigate={event => { event.preventDefault(); window.dispatchEvent(new CustomEvent("survivors:go", { detail: `services/${service.slug}` })) }}>{service.title}</Link>
            </h2>
          </article>
        ))}
      </section>
    ))}
  </>
}
