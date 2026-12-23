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
    .from(".app-window", { y: 26, scale: 0.97, opacity: 0, duration: 0.8 }, "-=0.35")
    .from(".chip", { scale: 0.9, opacity: 0, duration: 0.4, stagger: 0.07 }, "-=0.55")
    .from(".hero-card", { y: 10, opacity: 0, duration: 0.45, stagger: 0.06 }, "-=0.4");

  // Floating status chips: gentle idle motion.
  gsap.utils.toArray(".chip").forEach((chip, index) => {
    gsap.to(chip, {
      y: index % 2 === 0 ? -5 : 5,
      duration: 2.4 + index * 0.3,
      yoyo: true,
      repeat: -1,
      ease: "sine.inOut",
    });
  });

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

  // App window parallax while the hero is on screen.
  gsap.to(".app-window", {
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
