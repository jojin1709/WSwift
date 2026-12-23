// SPDX-License-Identifier: AGPL-3.0-only
// WSwift landing page animations (GSAP 3.15 + ScrollTrigger, vendored).
// Respects prefers-reduced-motion: with reduced motion nothing animates.
(() => {
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  if (reducedMotion || typeof window.gsap === "undefined") {
    return;
  }

  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);

  // Hero intro timeline.
  const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
  intro
    .from(".topbar > *", { y: -10, opacity: 0, duration: 0.45, stagger: 0.06 })
    .from(".hero h1", { y: 18, opacity: 0, duration: 0.7 }, "-=0.25")
    .from(".hero-sub", { y: 12, opacity: 0, duration: 0.55 }, "-=0.45")
    .from(".hero-cta > *", { y: 10, opacity: 0, duration: 0.5, stagger: 0.08 }, "-=0.35")
    .from(".hero-meta", { opacity: 0, duration: 0.4 }, "-=0.25")
    .from(".app-shot", { y: 26, scale: 0.97, opacity: 0, duration: 0.8 }, "-=0.35")
    .from(".hero-card", { y: 10, opacity: 0, duration: 0.45, stagger: 0.06 }, "-=0.4");

  // Amber glow pulse on the primary CTA.
  gsap.to(".hero-cta .primary-button", {
    boxShadow: "0 0 34px rgba(245, 158, 11, 0.38)",
    duration: 1.8,
    yoyo: true,
    repeat: -1,
    ease: "sine.inOut",
  });

  // Section content reveals on scroll (each section once).
  gsap.utils.toArray(".section").forEach((section) => {
    const items = section.querySelectorAll(
      "h2, .section-sub, .card, .media-card, .checks li, .docs-links a, .cost-note, .media-note"
    );
    if (items.length === 0) return;
    gsap.from(items, {
      y: 16,
      opacity: 0,
      duration: 0.55,
      stagger: 0.06,
      ease: "power2.out",
      scrollTrigger: { trigger: section, start: "top 85%", once: true },
    });
  });

  // Auto-scroll style: parallax drift on the real captures as they pass.
  gsap.utils.toArray(".media-frame img, .media-frame video").forEach((el) => {
    gsap.fromTo(
      el,
      { y: 16 },
      {
        y: -16,
        ease: "none",
        scrollTrigger: {
          trigger: el,
          start: "top bottom",
          end: "bottom top",
          scrub: 0.6,
        },
      }
    );
  });

  // Hero cards drift in alternating directions for depth.
  gsap.utils.toArray(".hero-card").forEach((card, index) => {
    gsap.to(card, {
      y: index % 2 === 0 ? -8 : 8,
      ease: "none",
      scrollTrigger: {
        trigger: ".hero",
        start: "top top",
        end: "bottom top",
        scrub: 0.6,
      },
    });
  });

  // App window parallax while the hero is on screen.
  gsap.to(".app-shot", {
    y: -14,
    ease: "none",
    scrollTrigger: {
      trigger: ".hero",
      start: "top top",
      end: "bottom top",
      scrub: 0.6,
    },
  });
})();
