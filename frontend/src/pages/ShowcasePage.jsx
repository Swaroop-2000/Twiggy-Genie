import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useScroll, useSpring, useTransform } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { searchRestaurants } from "../api";
import PinnedHero from "../components/PinnedHero";
import GenieLogo from "../components/GenieLogo";

gsap.registerPlugin(ScrollTrigger);
import {
  IconBag,
  IconChat,
  IconCompass,
  IconLogout,
  IconReceipt,
  IconShield,
  IconSparkles,
} from "../components/Icons";

/**
 * 6 Signature Dishes matching the reference video
 * (omitting the 2 non-veg items: Tandoori Chicken & Lamb Seekh Kebab).
 * Live prices/restaurants/ratings/ETAs enrich straight from Neon Postgres when matched.
 */
const SIGNATURE_BLUEPRINTS = [
  {
    key: "biryani",
    bigWord: "Biriyani",
    eyebrow: "Hyderabadi · Dum",
    defaultTitle: "Dum Biriyani",
    defaultDesc:
      "Aged basmati layered over saffron milk, mint, and toasted whole spices — sealed with dough and cooked slow on dum.",
    defaultPrice: 280,
    image: "/images/biryani.jpg",
    midImage: "/images/biryani_mid.jpg",
    explodedImage: "/images/biryani_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/01_biryani/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.12, cropX: 0.5, cropY: 0.48, displayScale: 1.06, offsetY: -6 },
    category: "BIRYANI",
    match: /\bbiryani\b|\bpulao\b/i,
  },
  {
    key: "makhani",
    bigWord: "Makhani",
    eyebrow: "North Indian · Rich",
    defaultTitle: "Paneer Butter Masala",
    defaultDesc:
      "Golden seared paneer cubes simmered in velvety charred-tomato gravy, cultured butter, Kashmiri chilli, cream, and kasuri methi.",
    defaultPrice: 260,
    image: "/images/makhani.jpg",
    explodedImage: "/images/makhani_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/02_makhani/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.14, cropX: 0.48, cropY: 0.45, displayScale: 1.1, offsetY: -10 },
    category: "CURRIES",
    match: /paneer\s+butter\s+masala|butter\s+paneer|\bmakhani\b(?!.*dal)|\bkorma\b|\bkadai\b/i,
  },
  {
    key: "tikka",
    bigWord: "Tikka",
    eyebrow: "Clay Oven · Charred",
    defaultTitle: "Paneer Tikka",
    defaultDesc:
      "Thick-cut paneer and bell peppers marinated in spiced hung yoghurt, blistered over glowing charcoal with mint chutney.",
    defaultPrice: 240,
    image: "/images/tandoori.jpg",
    explodedImage: "/images/tikka_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/03_tikka/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.12, cropX: 0.48, cropY: 0.47, displayScale: 1.12, offsetY: -4 },
    category: "GRILL",
    match: /paneer\s+tikka|\btikka\b/i,
  },
  {
    key: "dal",
    bigWord: "Dal",
    eyebrow: "Slow Simmered · Black",
    defaultTitle: "Dal Makhani",
    defaultDesc:
      "Whole urad lentils simmered overnight until silken, finished with sweet cream, roasted cardamom, and golden ghee.",
    defaultPrice: 220,
    image: "/images/dal_makhani.jpg",
    explodedImage: "/images/dal_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/04_dal/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.13, cropX: 0.5, cropY: 0.47, displayScale: 1.08, offsetY: -8 },
    category: "CURRIES",
    match: /dal\s+makhani|\bdal\b/i,
  },
  {
    key: "naan",
    bigWord: "Naan",
    eyebrow: "Tandoor · Brushed",
    defaultTitle: "Garlic Butter Naan",
    defaultDesc:
      "Hand-stretched leavened flatbread slapped onto the blazing tandoor wall and brushed with melted garlic herb butter.",
    defaultPrice: 90,
    image: "/images/naan.jpg",
    explodedImage: "/images/naan_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/05_naan/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.11, cropX: 0.5, cropY: 0.5, displayScale: 1.08, offsetY: -10 },
    category: "BREADS",
    match: /garlic.*naan|\bnaan\b|\broti\b|\bkulcha\b/i,
  },
  {
    key: "lassi",
    bigWord: "Lassi",
    eyebrow: "Chilled · Mango",
    defaultTitle: "Mango Lassi",
    defaultDesc:
      "Thick whipped dahi blended with ripe Alphonso mango pulp, a pinch of green cardamom, and chilled mint.",
    defaultPrice: 120,
    image: "/images/lassi.jpg",
    explodedImage: "/images/lassi_exploded.jpg",
    sequence: {
      basePath: "/cinematic/sequences/06_lassi/frame_",
      count: 84,
      ext: ".webp",
    },
    stageConfig: { cropScale: 1.12, cropX: 0.5, cropY: 0.46, displayScale: 1.14, offsetY: -8 },
    category: "DRINKS",
    match: /mango\s+lassi|\blassi\b|mango\s+shake/i,
  },
];

const DAL_PROCESS_CARDS = [
  {
    num: "01",
    title: "Soak",
    desc: "Whole black urad lentils soak overnight in cool water and are scrubbed clean until every grain shines.",
    image: "/images/dal_step_soak.jpg",
  },
  {
    num: "02",
    title: "Slow Simmer",
    desc: "Simmered gently for hours on glowing low heat with ginger, garlic, and Kashmiri red chilli until velvet-soft.",
    image: "/images/dal_step_simmer.jpg",
  },
  {
    num: "03",
    title: "Bloom Tadka",
    desc: "Eleven whole aromatics are toasted in golden ghee until the kitchen fills with warm cardamom and clove.",
    image: "/images/spices.jpg",
  },
  {
    num: "04",
    title: "Swirl & Finish",
    desc: "Finished off the flame with sweet fresh cream, cultured white butter, and crushed kasuri methi.",
    image: "/images/dal_step_finish.jpg",
  },
];

const ELEVEN_SPICES = [
  { name: "Saffron", note: "Kashmiri threads steeped in warm milk" },
  { name: "Green Cardamom", note: "Sweet, floral crushed pods" },
  { name: "Black Cardamom", note: "Smoky, deep camphor warmth" },
  { name: "Clove", note: "Sharp aromatic bud" },
  { name: "Cinnamon", note: "Woody Ceylon bark" },
  { name: "Star Anise", note: "Subtle licorice perfume" },
  { name: "Bay Leaf", note: "Herbal backbone in the stock" },
  { name: "Mace", note: "Lacy nutmeg outer aril" },
  { name: "Shahi Jeera", note: "Earthy royal caraway" },
  { name: "Black Pepper", note: "Freshly cracked heat" },
  { name: "Kewra", note: "Delicate screwpine floral finish" },
];

const MENU_TABS = ["ALL", "BIRYANI", "CURRIES", "GRILL", "BREADS", "DRINKS"];

const SPRING_CFG = { stiffness: 140, damping: 24, mass: 0.35 };

function classifyDish(name = "") {
  const n = name.toLowerCase();
  if (/biryani|pulao|rice/.test(n)) return "BIRYANI";
  if (/naan|roti|paratha|kulcha|bread/.test(n)) return "BREADS";
  if (/lassi|mango|shake|juice|chai|tea|coffee|dessert|sweet|gulab|kulfi|halwa|cake/.test(n)) return "DRINKS";
  if (/tikka|grill|roast|dosa|chaat|roll|pakora|samosa|idli|vada/.test(n)) return "GRILL";
  return "CURRIES";
}

function DishHeroSection({ item, index, onNavigate, onAddDish }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const smooth = useSpring(scrollYProgress, SPRING_CFG);

  // Continuous real-time scroll-linked transformation
  const imageY = useTransform(smooth, [0, 0.5, 1], [110, 0, -95]);
  const imageScale = useTransform(smooth, [0, 0.45, 0.65, 1], [0.78, 1.07, 1.03, 0.88]);
  const imageRotate = useTransform(smooth, [0, 0.5, 1], [index % 2 === 0 ? -7 : 7, 0, index % 2 === 0 ? 5 : -5]);
  const wordX = useTransform(smooth, [0, 1], [index % 2 === 0 ? -90 : 90, index % 2 === 0 ? 90 : -90]);
  const wordScale = useTransform(smooth, [0, 0.5, 1], [0.88, 1.08, 0.92]);
  const copyY = useTransform(smooth, [0, 0.5, 1], [60, 0, -50]);
  const copyOpacity = useTransform(smooth, [0.05, 0.28, 0.72, 0.95], [0.1, 1, 1, 0.15]);

  return (
    <section ref={ref} className="sv-hero-band">
      <motion.div
        className="sv-big-word"
        style={{ x: wordX, scale: wordScale }}
        aria-hidden="true"
      >
        {item.bigWord}
      </motion.div>

      <div className="sv-hero-inner">
        <motion.div
          className="sv-copy-col"
          style={{ opacity: copyOpacity, y: copyY }}
        >
          <div className="sv-num-row">
            <span className="sv-num">{String(index + 1).padStart(2, "0")}</span>
            <span className="sv-eyebrow">{item.eyebrow}</span>
          </div>

          <h2 className="sv-title">{item.title}</h2>
          <p className="sv-desc">{item.desc}</p>

          <div className="sv-meta-row">
            <span className="sv-price">₹{item.price}</span>
            {item.rating && (
              <span className="pill rating">
                <IconStar size={11} /> {Number(item.rating).toFixed(1)}
              </span>
            )}
            {item.eta && (
              <span className="pill neutral">
                <IconClock size={12} /> ~{item.eta} min
              </span>
            )}
            {item.spice >= 3 && (
              <span className="pill brand-soft">
                <IconFlame size={12} /> Spice {item.spice}/5
              </span>
            )}
          </div>

          {item.restaurantName && (
            <div className="sv-kitchen-tag">
              Live at <strong>{item.restaurantName}</strong>
            </div>
          )}

          <div className="sv-cta-row">
            {item.dishId ? (
              <button type="button" className="sc-btn-primary" onClick={() => onAddDish(item.rawDish)}>
                Add to Cart · ₹{item.price}
                <IconArrowRight size={15} />
              </button>
            ) : (
              <button type="button" className="sc-btn-primary" onClick={() => onNavigate("explore")}>
                Order Safe Match
                <IconArrowRight size={15} />
              </button>
            )}
            <button type="button" className="sc-btn-ghost" onClick={() => onNavigate("explore")}>
              To the menu →
            </button>
          </div>
        </motion.div>

        <motion.div
          className="sv-visual-col"
          style={{ y: imageY, scale: imageScale, rotate: imageRotate }}
        >
          <div className="sv-visual-halo" aria-hidden="true" />
          <img
            src={item.image}
            alt={item.title}
            className="sv-hero-img"
            loading={index < 2 ? "eager" : "lazy"}
          />
        </motion.div>
      </div>
    </section>
  );
}

const DAL_STORY_TOKENS = [
  { text: "Every" }, { text: "pot" }, { text: "begins" }, { text: "before" }, { text: "sunrise." },
  { text: "Whole" }, { text: "black" }, { text: "urad" }, { text: "lentils" }, { text: "soak" },
  { text: "overnight" }, { text: "in" }, { text: "cool" }, { text: "water," },
  { text: "simmer" }, { text: "slowly" }, { text: "on" },
  { img: "/images/dal_makhani.jpg", alt: "Dal Makhani" },
  { text: "glowing" }, { text: "coals" }, { text: "until" }, { text: "velvet-smooth," }, { text: "and" },
  { img: "/images/spices.jpg", alt: "Whole toasted spices" },
  { text: "eleven" }, { text: "whole" }, { text: "spices" }, { text: "bloom" }, { text: "in" },
  { text: "hot" }, { text: "ghee" }, { text: "until" }, { text: "the" }, { text: "kitchen" },
  { text: "hums" }, { text: "with" }, { text: "warmth." },
  { text: "Then" }, { text: "we" }, { text: "fold" }, { text: "in" }, { text: "sweet" },
  { text: "cream" }, { text: "and" },
  { img: "/images/dal_exploded.jpg", alt: "Cream and butter swirl" },
  { text: "cultured" }, { text: "butter." },
  { text: "That", gold: true }, { text: "is", gold: true }, { text: "patience.", gold: true },
];

const SCATTER_SPICES = [
  { left: "10%", top: "18%", size: 8, rot: 22, drift: -75 },
  { left: "22%", top: "46%", size: 5, rot: -35, drift: -50 },
  { left: "34%", top: "24%", size: 11, rot: 65, drift: -95 },
  { left: "48%", top: "58%", size: 6, rot: -18, drift: -65 },
  { left: "62%", top: "20%", size: 9, rot: 42, drift: -110 },
  { left: "74%", top: "52%", size: 7, rot: -55, drift: -70 },
  { left: "86%", top: "28%", size: 10, rot: 14, drift: -90 },
  { left: "91%", top: "64%", size: 5, rot: 80, drift: -55 },
  { left: "16%", top: "70%", size: 6, rot: -40, drift: -80 },
  { left: "55%", top: "36%", size: 4, rot: 50, drift: -45 },
];

function DalStorySection({ ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const words = gsap.utils.toArray(".sv-story-word");
      const thumbs = gsap.utils.toArray(".sv-inline-thumb");

      gsap.set(words, { opacity: 0.16, y: 10 });
      gsap.set(thumbs, { scale: 0.55, opacity: 0.15, rotation: -18 });

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: ref.current,
          start: "top 78%",
          end: "bottom 42%",
          scrub: 0.45,
          refreshPriority: 4,
          invalidateOnRefresh: true,
        },
      });

      tl.to(
        words,
        {
          opacity: 1,
          y: 0,
          stagger: 0.055,
          duration: 0.25,
          ease: "power2.out",
        },
        0
      );

      thumbs.forEach((thumb, idx) => {
        const startAt = idx === 0 ? 0.55 : idx === 1 ? 0.92 : 1.75;
        tl.to(
          thumb,
          {
            scale: 1.08,
            opacity: 1,
            rotation: idx % 2 === 0 ? 8 : -10,
            duration: 0.45,
            ease: "back.out(1.4)",
          },
          startAt
        );
        tl.to(
          thumb,
          {
            rotation: idx % 2 === 0 ? 18 : -20,
            scale: 1,
            duration: 0.9,
            ease: "none",
          },
          startAt + 0.45
        );
      });
    }, ref);

    return () => ctx.revert();
  }, [ready]);

  return (
    <section ref={ref} className="sv-story-band">
      <div className="sv-story-eyebrow">Slow-cooked · The craft behind the bowl</div>
      <p className="sv-story-para">
        {DAL_STORY_TOKENS.map((tok, i) =>
          tok.img ? (
            <React.Fragment key={`img-${i}`}>
              {" "}
              <img src={tok.img} alt={tok.alt} className="sv-inline-thumb" />{" "}
            </React.Fragment>
          ) : (
            <span
              key={`w-${i}`}
              className={`sv-story-word ${tok.gold ? "is-gold" : ""}`}
            >
              {tok.text}{" "}
            </span>
          )
        )}
      </p>
    </section>
  );
}

function ProcessStripSection({ ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const cards = gsap.utils.toArray(".sv-proc-card");
      const imgs = gsap.utils.toArray(".sv-proc-img-wrap img");
      const startRots = [-5, 4, -3.5, 4.5];

      cards.forEach((card, i) => {
        gsap.set(card, {
          y: 44,
          rotation: startRots[i % 4],
          opacity: 0,
          transformOrigin: "50% 60%",
        });
      });
      gsap.set(imgs, { clipPath: "inset(16% 0% 0% 0%)", scale: 1.12 });

      const seq = gsap.timeline({ paused: true });
      seq.to(
        cards,
        {
          y: 0,
          rotation: 0,
          opacity: 1,
          duration: 0.56,
          stagger: 0.11,
          ease: "power3.out",
        },
        0
      );
      seq.to(
        imgs,
        {
          clipPath: "inset(0% 0% 0% 0%)",
          scale: 1,
          duration: 0.62,
          stagger: 0.11,
          ease: "power2.out",
        },
        0.04
      );

      // Native IntersectionObserver guarantees crisp visible animation on BOTH desktop & mobile!
      let hasPlayed = false;
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.18) {
            if (!hasPlayed) {
              hasPlayed = true;
              seq.restart();
            }
          } else if (!entry.isIntersecting && entry.boundingClientRect.top > 0) {
            hasPlayed = false;
            seq.pause(0);
          }
        },
        { threshold: [0, 0.18] }
      );
      io.observe(ref.current);
    }, ref);

    return () => {
      if (io) io.disconnect();
      ctx.revert();
    };
  }, [ready]);

  return (
    <section ref={ref} className="sv-process-band">
      <div className="sv-process-row">
        {DAL_PROCESS_CARDS.map((card) => (
          <article key={card.num} className="sv-proc-card">
            <div className="sv-proc-img-wrap">
              <img src={card.image} alt={card.title} loading="lazy" />
            </div>
            <div className="sv-proc-body">
              <span className="sv-proc-num">{card.num}</span>
              <h3>{card.title}</h3>
              <p>{card.desc}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function MaskedWordSection({ kitchenCount, city, ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const mm = gsap.matchMedia();

    // Desktop: full dramatic pinned zoom-through
    mm.add("(min-width: 961px)", () => {
      const word = ref.current.querySelector(".sv-mask-word");
      const cap = ref.current.querySelector(".sv-mask-caption");
      const glow = ref.current.querySelector(".sv-mask-glow");

      gsap.set(word, { scale: 0.92, opacity: 0.85, backgroundPosition: "50% 60%" });
      gsap.set(cap, { opacity: 0.55, y: 14 });
      gsap.set(glow, { opacity: 0.45, scale: 0.9 });

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: ref.current,
          start: "top top",
          end: "+=70%",
          pin: true,
          scrub: 0.35,
          anticipatePin: 1,
          refreshPriority: 2,
          invalidateOnRefresh: true,
        },
      });

      // Stage A: Immediate bold presence -> crisp center lock
      tl.to(word, { scale: 1.08, opacity: 1, backgroundPosition: "50% 50%", duration: 0.32, ease: "power2.out" }, 0)
        .to(glow, { opacity: 0.78, scale: 1.15, duration: 0.32, ease: "sine.out" }, 0)
        .to(cap, { opacity: 1, y: 0, duration: 0.24, ease: "power2.out" }, 0.04);

      // Stage B: Clean dramatic zoom-through, framed inside the viewport
      tl.to(word, { scale: 1.55, backgroundPosition: "50% 36%", duration: 0.62, ease: "power2.in" }, 0.34)
        .to(word, { opacity: 0, duration: 0.22, ease: "power1.in" }, 0.78)
        .to(cap, { opacity: 0, y: -14, duration: 0.2, ease: "power2.in" }, 0.66)
        .to(glow, { opacity: 0, scale: 1.5, duration: 0.28, ease: "power2.in" }, 0.72);
    });

    // Mobile: smooth non-pinned scroll zoom (zero blank void below MAKHANI!)
    mm.add("(max-width: 960px)", () => {
      const word = ref.current.querySelector(".sv-mask-word");
      const cap = ref.current.querySelector(".sv-mask-caption");
      const glow = ref.current.querySelector(".sv-mask-glow");

      gsap.set(word, { scale: 0.9, opacity: 0.9, backgroundPosition: "50% 58%" });
      gsap.set(cap, { opacity: 0.65, y: 12 });
      gsap.set(glow, { opacity: 0.45, scale: 0.92 });

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: ref.current,
          start: "top 88%",
          end: "bottom 12%",
          scrub: 0.35,
          invalidateOnRefresh: true,
        },
      });

      tl.to(word, { scale: 1.16, opacity: 1, backgroundPosition: "50% 42%", ease: "none" }, 0)
        .to(glow, { opacity: 0.8, scale: 1.18, ease: "none" }, 0)
        .to(cap, { opacity: 1, y: 0, ease: "power2.out" }, 0.15);
    });

    return () => mm.revert();
  }, [ready]);

  return (
    <section ref={ref} className="sv-mask-band">
      <div className="sv-mask-glow" aria-hidden="true" />
      <div className="sv-mask-word">MAKHANI</div>
      <div className="sv-mask-caption">
        Open, and the table goes quiet · {kitchenCount || 20}+ safe kitchens in {city}
      </div>
    </section>
  );
}

function SpicesScrollSection({ ready }) {
  const ref = useRef(null);
  const [activeSpiceIdx, setActiveSpiceIdx] = useState(0);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const wheel = ref.current.querySelector(".sv-spices-img-wrap");
      const sweepImg = ref.current.querySelector(".sv-spice-sweep-img");
      const sweepTitle = ref.current.querySelector(".sv-spice-sweep-title");
      const items = gsap.utils.toArray(".sv-spice-item");

      // 0:19–0:20 Real horizontal parallax spice photography sweep across dark void
      if (sweepImg) {
        gsap.fromTo(
          sweepImg,
          { xPercent: -8, scale: 1.08, opacity: 0.35 },
          {
            xPercent: 8,
            scale: 1.18,
            opacity: 0.9,
            ease: "none",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 95%",
              end: "top 10%",
              scrub: 0.45,
              refreshPriority: 1,
              invalidateOnRefresh: true,
            },
          }
        );
      }
      if (sweepTitle) {
        gsap.fromTo(
          sweepTitle,
          { y: 28, opacity: 0.25 },
          {
            y: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 88%",
              end: "top 40%",
              scrub: 0.4,
              refreshPriority: 1,
              invalidateOnRefresh: true,
            },
          }
        );
      }

      // 0:20–0:22 Seamless radial-masked rotating spice platter synced to scroll
      if (wheel) {
        gsap.fromTo(
          wheel,
          { rotation: -45, scale: 0.9 },
          {
            rotation: 95,
            scale: 1.06,
            ease: "none",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 70%",
              end: "bottom 20%",
              scrub: 0.45,
              refreshPriority: 1,
              invalidateOnRefresh: true,
            },
          }
        );
      }

      // Focal-band active row highlight across all 11 spices
      items.forEach((item, idx) => {
        ScrollTrigger.create({
          trigger: item,
          start: "top 62%",
          end: "bottom 38%",
          refreshPriority: 0,
          onEnter: () => setActiveSpiceIdx(idx),
          onEnterBack: () => setActiveSpiceIdx(idx),
        });
      });
    }, ref);

    return () => ctx.revert();
  }, [ready]);

  return (
    <section ref={ref} className="sv-spices-band">
      <div className="sv-spice-sweep" aria-hidden="true">
        <img src="/images/spices.jpg" alt="" className="sv-spice-sweep-img" loading="lazy" />
        <div className="sv-spice-sweep-scrim" />
        <div className="sv-spice-sweep-title">
          Once in, <span className="sc-gold-italic">the table never leaves.</span>
        </div>
      </div>

      <div className="sv-spices-grid">
        <div className="sv-spices-sticky">
          <span className="sc-open-eyebrow">Toasted whole · Ground fresh</span>
          <h2>
            Eleven spices.
            <br />
            <span className="sc-gold-italic">Toasted every morning.</span>
          </h2>
          <div className="sv-spices-wheel-frame">
            <div className="sv-spices-aura" aria-hidden="true" />
            <div className="sv-spices-img-wrap">
              <img src="/images/spices.jpg" alt="Eleven whole spices" loading="lazy" />
            </div>
          </div>
        </div>

        <div className="sv-spices-list">
          {ELEVEN_SPICES.map((sp, i) => {
            const isActive = i === activeSpiceIdx;
            return (
              <div
                key={sp.name}
                className={`sv-spice-item ${isActive ? "is-active" : ""}`}
                onMouseEnter={() => setActiveSpiceIdx(i)}
              >
                <span className="sv-spice-bar" aria-hidden="true" />
                <span className="sv-spice-num">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{sp.name}</h3>
                  <p>{sp.note}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const GALLERY_CARDS = [
  {
    title: "Paneer Tikka",
    subtitle: "Charred over glowing charcoal",
    image: "/images/tandoori.jpg",
    price: 240,
  },
  {
    title: "Paneer Butter Masala",
    subtitle: "Velvety tomato & cultured butter",
    image: "/images/makhani.jpg",
    price: 260,
  },
  {
    title: "Dal Makhani",
    subtitle: "Simmered overnight in copper",
    image: "/images/dal_makhani.jpg",
    price: 220,
  },
];

function FoodGallerySection({ ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const cards = gsap.utils.toArray(".sv-gal-card");
      const imgs = gsap.utils.toArray(".sv-gal-card img");
      const yFrom = [40, 64, 34];
      const yTo = [-18, -8, -24];

      // Reach full crisp opacity EARLY while entering (no lingering dim cards!)
      cards.forEach((card, i) => {
        gsap.fromTo(
          card,
          { opacity: 0.25 },
          {
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 88%",
              end: "top 44%",
              scrub: 0.35,
              refreshPriority: -1,
              invalidateOnRefresh: true,
            },
          }
        );
        gsap.fromTo(
          card,
          { y: yFrom[i % 3] },
          {
            y: yTo[i % 3],
            ease: "none",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 92%",
              end: "bottom 15%",
              scrub: 0.4,
              refreshPriority: -1,
              invalidateOnRefresh: true,
            },
          }
        );
      });

      imgs.forEach((img) => {
        gsap.fromTo(
          img,
          { clipPath: "inset(10% 0% 0% 0%)", scale: 1.12 },
          {
            clipPath: "inset(0% 0% 0% 0%)",
            scale: 1.02,
            ease: "power2.out",
            scrollTrigger: {
              trigger: ref.current,
              start: "top 86%",
              end: "top 38%",
              scrub: 0.4,
              refreshPriority: -1,
              invalidateOnRefresh: true,
            },
          }
        );
      });
    }, ref);

    return () => ctx.revert();
  }, [ready]);

  return (
    <section ref={ref} className="sv-gallery-band" aria-label="Featured Kitchen Gallery">
      <div className="sv-gallery-grid">
        {GALLERY_CARDS.map((card) => (
          <article key={card.title} className="sv-gal-card">
            <div className="sv-gal-img-wrap">
              <img src={card.image} alt={card.title} loading="lazy" />
              <div className="sv-gal-scrim" aria-hidden="true" />
              <div className="sv-gal-caption">
                <h3>{card.title}</h3>
                <span>{card.subtitle}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ButterPatienceSection({ ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const lines = gsap.utils.toArray(".sv-butter-line");
      const leftThumb = ref.current.querySelector(".sv-butter-thumb.left");
      const rightThumb = ref.current.querySelector(".sv-butter-thumb.right");
      const stream = ref.current.querySelector(".sv-ghee-video-wrap");
      const videoEl = ref.current.querySelector(".sv-ghee-video");
      const aura = ref.current.querySelector(".sv-butter-aura");

      // Strict hidden start: ZERO words visible before ghee starts pouring
      gsap.set(lines, { yPercent: 108, opacity: 0 });
      if (stream) gsap.set(stream, { scale: 1.04, opacity: 0.95 });
      if (aura) gsap.set(aura, { scale: 0.85, opacity: 0.45 });
      if (leftThumb) gsap.set(leftThumb, { y: 40, opacity: 0.92 });
      if (rightThumb) gsap.set(rightThumb, { y: -40, opacity: 0.92 });

      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.currentTime = 0;
        } catch {
          // ignore
        }
      }

      // Real-time timed sequence (paused until 45% of section is actually on screen!)
      const seq = gsap.timeline({ paused: true });
      if (aura) {
        seq.to(aura, { scale: 1.16, opacity: 0.92, duration: 1.2, ease: "sine.out" }, 0);
      }
      if (stream) {
        seq.to(stream, { scale: 1.1, opacity: 1, duration: 1.6, ease: "power1.out" }, 0);
      }
      // Wait 0.55s so the user watches the molten ghee pour FIRST, then reveal words 1-by-1
      seq.to(
        lines,
        {
          yPercent: 0,
          opacity: 1,
          duration: 0.55,
          stagger: 0.42,
          ease: "power3.out",
        },
        0.55
      );

      // Gentle continuous parallax on the two full-strength flanking photos
      if (leftThumb) {
        gsap.to(leftThumb, {
          y: -55,
          ease: "none",
          scrollTrigger: {
            trigger: ref.current,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.35,
            refreshPriority: -2,
            invalidateOnRefresh: true,
          },
        });
      }
      if (rightThumb) {
        gsap.to(rightThumb, {
          y: 55,
          ease: "none",
          scrollTrigger: {
            trigger: ref.current,
            start: "top bottom",
            end: "bottom top",
            scrub: 0.35,
            refreshPriority: -2,
            invalidateOnRefresh: true,
          },
        });
      }

      // Use native IntersectionObserver so dynamic DB content above can NEVER shift this trigger early!
      let hasPlayed = false;
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.42) {
            if (!hasPlayed) {
              hasPlayed = true;
              if (videoEl) {
                try {
                  videoEl.currentTime = 0;
                  videoEl.play().catch(() => {});
                } catch {
                  // ignore
                }
              }
              seq.restart();
            }
          } else if (!entry.isIntersecting) {
            if (videoEl) videoEl.pause();
            // Only reset if user scrolled back ABOVE the section (never when exiting downward!)
            if (entry.boundingClientRect.top > 0) {
              hasPlayed = false;
              if (videoEl) {
                try {
                  videoEl.currentTime = 0;
                } catch {
                  // ignore
                }
              }
              seq.pause(0);
            }
          }
        },
        { threshold: [0, 0.42] }
      );
      io.observe(ref.current);
    }, ref);

    return () => {
      if (io) io.disconnect();
      ctx.revert();
    };
  }, [ready]);

  return (
    <section ref={ref} className="sv-butter-band">
      <div className="sv-butter-aura" aria-hidden="true" />
      <div className="sv-ghee-video-wrap" aria-hidden="true">
        <video
          className="sv-ghee-video"
          src="/cinematic/sequences/ghee_pour.mp4"
          muted
          playsInline
          preload="auto"
        />
        <div className="sv-ghee-video-scrim" />
      </div>
      <img
        src="/images/makhani.jpg"
        alt=""
        className="sv-butter-thumb left"
        loading="lazy"
      />
      <img
        src="/images/dal_makhani.jpg"
        alt=""
        className="sv-butter-thumb right"
        loading="lazy"
      />
      <h2 className="sv-butter-headline">
        <span className="sv-butter-mask"><span className="sv-butter-line">Butter.</span></span>
        <span className="sv-butter-mask"><span className="sv-butter-line sc-gold-italic">Ghee.</span></span>
        <span className="sv-butter-mask"><span className="sv-butter-line">Patience.</span></span>
      </h2>
    </section>
  );
}

function ClosingLiftSection({ kitchenCount, city, onNavigate, ready }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!ready || !ref.current) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let io = null;
    const ctx = gsap.context(() => {
      const card = ref.current.querySelector(".sc-closing-card");
      const pot = ref.current.querySelector(".sc-loader-pot");
      const heading = ref.current.querySelector("h2");
      const sub = ref.current.querySelector("p");
      const ctas = ref.current.querySelector(".sc-opening-ctas");

      if (card) gsap.set(card, { y: 44, scale: 0.95, opacity: 0 });
      if (pot) gsap.set(pot, { y: 18, scale: 0.76, opacity: 0 });
      if (heading) gsap.set(heading, { y: 24, opacity: 0 });
      if (sub) gsap.set(sub, { y: 18, opacity: 0 });
      if (ctas) gsap.set(ctas, { y: 16, opacity: 0 });

      const seq = gsap.timeline({ paused: true });
      if (card) {
        seq.to(card, { y: 0, scale: 1, opacity: 1, duration: 0.55, ease: "power3.out" }, 0);
      }
      if (pot) {
        seq.to(pot, { y: 0, scale: 1, opacity: 1, duration: 0.42, ease: "back.out(1.5)" }, 0.14);
      }
      if (heading) {
        seq.to(heading, { y: 0, opacity: 1, duration: 0.46, ease: "power3.out" }, 0.24);
      }
      if (sub) {
        seq.to(sub, { y: 0, opacity: 1, duration: 0.4, ease: "power2.out" }, 0.36);
      }
      if (ctas) {
        seq.to(ctas, { y: 0, opacity: 1, duration: 0.42, ease: "power2.out" }, 0.48);
      }

      // Native IntersectionObserver guarantees entrance plays ONLY when 30% of closing card is live on screen!
      let hasPlayed = false;
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.28) {
            if (!hasPlayed) {
              hasPlayed = true;
              seq.restart();
            }
          } else if (!entry.isIntersecting && entry.boundingClientRect.top > 0) {
            hasPlayed = false;
            seq.pause(0);
          }
        },
        { threshold: [0, 0.28] }
      );
      io.observe(ref.current);
    }, ref);

    return () => {
      if (io) io.disconnect();
      ctx.revert();
    };
  }, [ready]);

  return (
    <section ref={ref} className="sc-closing-section">
      <div className="sc-closing-card">
        <div className="sc-loader-pot" style={{ margin: "0 auto 18px" }} aria-hidden="true">
          <span className="sc-steam s1" />
          <span className="sc-steam s2" />
          <span className="sc-steam s3" />
          <IconSparkles size={24} />
        </div>
        <h2>
          Come lift <span className="sc-gold-italic">the lid.</span>
        </h2>
        <p>
          Order safely with voice &amp; Hinglish in Genie Chat, or browse all{" "}
          {kitchenCount || 20}+ open kitchens in {city}.
        </p>
        <div className="sc-opening-ctas">
          <button
            type="button"
            className="sc-btn-primary lg"
            onClick={() => onNavigate("chat")}
          >
            <IconChat size={16} />
            Launch Genie Chat
          </button>
          <button
            type="button"
            className="sc-btn-ghost lg"
            onClick={() => onNavigate("explore")}
          >
            <IconCompass size={16} />
            Explore Full Menus
          </button>
        </div>
      </div>

      <footer className="sv-footer">
        <div className="sv-footer-left">
          <span className="sv-footer-brand">Twiggy Genie</span>
          <span>Safe AI Food Commerce · {city}</span>
        </div>
        <div className="sv-footer-right">
          <span>Code-enforced diet &amp; allergen guardrails</span>
          <span className="sv-footer-dot">·</span>
          <span>MCP + Streaming Chat</span>
        </div>
      </footer>
    </section>
  );
}

export default function ShowcasePage({
  token,
  user,
  cartCount,
  activeOrderCount,
  onNavigate,
  onAddDish,
  onOpenLogout,
}) {
  const [showLoader, setShowLoader] = useState(true);
  const [progress, setProgress] = useState(0);
  const [dbDishes, setDbDishes] = useState([]);
  const [kitchenCount, setKitchenCount] = useState(0);
  const [activeMenuTab, setActiveMenuTab] = useState("ALL");
  const [hoveredSigKey, setHoveredSigKey] = useState("dal");

  // Global scroll progress bar at top of showcase
  const { scrollYProgress: pageScroll } = useScroll();
  const barScaleX = useSpring(pageScroll, { stiffness: 180, damping: 30, restDelta: 0.001 });

  // Always start at the top when switching back to Home from another tab
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Silky Lenis inertia scrolling synced 1:1 with GSAP ScrollTrigger (cleaned up when leaving Showcase)
  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: "vertical",
      gestureOrientation: "vertical",
      smoothWheel: true,
      wheelMultiplier: 0.9,
      touchMultiplier: 1.4,
    });

    lenis.on("scroll", ScrollTrigger.update);

    const onTick = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(onTick);
      lenis.destroy();
    };
  }, []);

  // 0:00 FAST real asset preloader: opening sequence frame_001 + base hero imagery
  useEffect(() => {
    const urls = SIGNATURE_BLUEPRINTS.flatMap((bp) => [
      bp.sequence ? `${bp.sequence.basePath}001${bp.sequence.ext}` : bp.image,
      bp.image,
    ]).filter(Boolean);
    let loaded = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      setProgress(100);
      setShowLoader(false);
    };

    const onAssetDone = () => {
      loaded += 1;
      const pct = Math.min(100, Math.round((loaded / urls.length) * 100));
      setProgress((prev) => Math.max(prev, pct));
      if (loaded >= urls.length) finish();
    };

    urls.forEach((src) => {
      const img = new Image();
      img.onload = onAssetDone;
      img.onerror = onAssetDone;
      img.src = src;
    });

    // Crisp safety cap so preloader never lingers
    const maxTimer = setTimeout(finish, 1200);
    return () => {
      finished = true;
      clearTimeout(maxTimer);
    };
  }, []);

  // Load real safe dishes live from Neon Postgres (ZERO backend or database changes)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await searchRestaurants(token, {
          city: user.city,
          open_only: true,
          limit: 30,
        });
        if (cancelled) return;
        const restaurants = res.restaurants || [];
        setKitchenCount(res.total_matches ?? restaurants.length);
        const flat = [];
        for (const r of restaurants) {
          for (const d of r.top_matching_dishes || []) {
            flat.push({
              ...d,
              restaurantName: r.name,
              restaurantCuisine: r.cuisine,
              category: classifyDish(d.name),
            });
          }
        }
        setDbDishes(flat);
      } catch {
        setDbDishes([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, user.city, user.diet, user.allergens]);

  const signatureDishes = useMemo(() => {
    const usedIds = new Set();
    return SIGNATURE_BLUEPRINTS.map((bp) => {
      const match = dbDishes.find((d) => !usedIds.has(d.id) && bp.match.test(d.name));
      if (match) {
        usedIds.add(match.id);
        return {
          ...bp,
          dishId: match.id,
          rawDish: match,
          title: match.name,
          price: match.price,
          rating: match.rating,
          eta: match.delivery_eta_minutes,
          spice: match.spice_level,
          restaurantName: match.restaurantName,
        };
      }
      return {
        ...bp,
        dishId: null,
        rawDish: null,
        title: bp.defaultTitle,
        price: bp.defaultPrice,
        rating: 4.6,
        eta: 28,
        spice: bp.key === "tikka" || bp.key === "biryani" ? 3 : 2,
        restaurantName: null,
      };
    });
  }, [dbDishes]);

  // Refresh ScrollTrigger layout whenever dynamic Neon DB dishes change page height!
  useEffect(() => {
    if (showLoader) return;
    const t = setTimeout(() => {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    }, 120);
    return () => clearTimeout(t);
  }, [dbDishes.length, showLoader]);

  const filteredMenuDishes = useMemo(() => {
    if (activeMenuTab === "ALL") return dbDishes.slice(0, 12);
    const hits = dbDishes.filter((d) => d.category === activeMenuTab);
    return hits.length > 0 ? hits.slice(0, 12) : dbDishes.slice(0, 6);
  }, [dbDishes, activeMenuTab]);

  const hoveredSig =
    signatureDishes.find((d) => d.key === hoveredSigKey) || signatureDishes[0];

  const dietLabel =
    user?.diet === "nonveg"
      ? "Non-Veg"
      : user?.diet
        ? user.diet.charAt(0).toUpperCase() + user.diet.slice(1)
        : "Veg";

  return (
    <div className="sc-page">
      {/* Real-time Scroll Progress Hairline */}
      <motion.div className="sv-progress-bar" style={{ scaleX: barScaleX }} aria-hidden="true" />

      {/* 0:00 "LIFTING THE LID..." Loader */}
      <AnimatePresence>
        {showLoader && (
          <motion.div
            className="sc-loader"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => setShowLoader(false)}
          >
            <div className="sc-loader-pot" aria-hidden="true">
              <span className="sc-steam s1" />
              <span className="sc-steam s2" />
              <span className="sc-steam s3" />
              <IconSparkles size={26} />
            </div>
            <div className="sc-loader-pct">{progress}%</div>
            <div className="sc-loader-label">Lifting the lid…</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimal Floating Top Navigation Bar (NO Sidebar on Showcase!) */}
      <header className="sc-topbar">
        <div className="sc-topbar-inner">
          <div className="sc-brand">
            <div className="brand-mark is-genie-logo">
              <GenieLogo size={34} mode="idle" glow={false} />
            </div>
            <div>
              <div className="sc-brand-name">Twiggy Genie</div>
              <div className="sc-brand-sub">AI Food Commerce</div>
            </div>
          </div>

          <nav className="sc-top-nav" aria-label="Showcase navigation">
            <button type="button" onClick={() => onNavigate("chat")}>
              <IconChat size={15} />
              <span>Genie Chat</span>
            </button>
            <button type="button" onClick={() => onNavigate("explore")}>
              <IconCompass size={15} />
              <span>Explore Menus</span>
            </button>
            <button type="button" onClick={() => onNavigate("orders")}>
              <IconReceipt size={15} />
              <span>Orders</span>
              {activeOrderCount > 0 && <span className="sc-nav-badge">{activeOrderCount}</span>}
            </button>
          </nav>

          <div className="sc-top-actions">
            <span className="sc-guard-chip">
              <IconShield size={12} /> {dietLabel} · {user.city}
            </span>
            <button
              type="button"
              className="sc-cart-pill"
              onClick={() => onNavigate("explore")}
            >
              <IconBag size={14} />
              <span>{cartCount > 0 ? cartCount : "Order Now"}</span>
            </button>
            <button
              type="button"
              className="sc-icon-logout"
              onClick={onOpenLogout}
              title="Sign out"
              aria-label="Sign out"
            >
              <IconLogout size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Phase 1: Single Pinned GSAP ScrollTrigger Hero (01 Biriyani -> 06 Lassi, NO Tandoori/Seekh) */}
      <PinnedHero
        dishes={signatureDishes}
        ready={!showLoader}
        onAddDish={onAddDish}
        onNavigate={onNavigate}
      />

      {/* Dal Makhani Craft Story (continuous scroll-linked paragraph & rotating inline thumbnails) */}
      <DalStorySection ready={!showLoader} />

      {/* 4-Step Dal Makhani Process Strip (continuous scroll-linked fan & un-tilt) */}
      <ProcessStripSection ready={!showLoader} />

      {/* Giant Masked Typography Zoom ("MAKHANI") */}
      <MaskedWordSection kitchenCount={kitchenCount} city={user.city} ready={!showLoader} />

      {/* Eleven Spices Split Sticky Section (continuous scroll-rotating spice wheel) */}
      <SpicesScrollSection ready={!showLoader} />

      {/* "the whole table." Interactive Signature List + Live Filterable DB Grid */}
      <section className="sv-table-band">
        <div className="sv-table-head">
          <span className="sc-open-eyebrow">Made for the whole table</span>
          <h2>
            the <span className="sc-gold-italic">whole table.</span>
          </h2>
          <p className="sv-table-helper">
            Tap any signature dish to preview it — use <strong>+ ADD</strong> to add straight to your cart, or open <strong>Explore Menus</strong> to browse more restaurants.
          </p>
        </div>

        <div className="sv-sig-split">
          <div className="sv-sig-list">
            {signatureDishes.map((d) => {
              const active = d.key === hoveredSigKey;
              return (
                <button
                  key={d.key}
                  type="button"
                  className={`sv-sig-row ${active ? "active" : ""}`}
                  onMouseEnter={() => setHoveredSigKey(d.key)}
                  onFocus={() => setHoveredSigKey(d.key)}
                  onClick={() => setHoveredSigKey(d.key)}
                >
                  <span className="sv-sig-name">{d.title}</span>
                  <span className="sv-sig-price">₹{d.price}</span>
                </button>
              );
            })}
          </div>

          <div className="sv-sig-preview">
            <AnimatePresence mode="wait">
              <motion.div
                key={hoveredSig.key}
                className="sv-sig-preview-card"
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: -8 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <img src={hoveredSig.image} alt={hoveredSig.title} />
                <div className="sv-sig-preview-meta">
                  <div>
                    <strong>{hoveredSig.title}</strong>
                    <span>{hoveredSig.restaurantName || `Curated in ${user.city}`}</span>
                  </div>
                  <span className="sv-price">₹{hoveredSig.price}</span>
                </div>
                <div className="sv-sig-preview-actions">
                  {hoveredSig.rawDish ? (
                    <button
                      type="button"
                      className="btn secondary add-btn"
                      onClick={() => onAddDish(hoveredSig.rawDish)}
                    >
                      + ADD · ₹{hoveredSig.price}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="sv-sig-browse-btn"
                    onClick={() => onNavigate("explore")}
                  >
                    Browse kitchens →
                  </button>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <div className="sv-grid-tabs">
          {MENU_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`chip ${activeMenuTab === tab ? "active-dark" : ""}`}
              onClick={() => setActiveMenuTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="sv-menu-grid">
          {filteredMenuDishes.map((d) => (
            <div key={d.id} className="sv-menu-item">
              <div className="sv-menu-item-info">
                <div className="dish-title-row">
                  <span className={`diet-dot ${d.veg_type}`} />
                  <strong>{d.name}</strong>
                </div>
                <span className="sv-menu-rest">
                  {d.restaurantName} · ~{d.delivery_eta_minutes} min
                </span>
              </div>
              <div className="sv-menu-item-right">
                <span className="sv-menu-price">₹{d.price}</span>
                <button
                  type="button"
                  className="btn secondary add-btn"
                  onClick={() => onAddDish(d)}
                >
                  + ADD
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* "Butter. Ghee. Patience." (real pouring molten ghee + timed word-by-word reveal) */}
      <ButterPatienceSection ready={!showLoader} />

      {/* "Come lift the lid." Closing Footer CTA (GSAP lift reveal + minimal footer) */}
      <ClosingLiftSection
        kitchenCount={kitchenCount}
        city={user.city}
        onNavigate={onNavigate}
        ready={!showLoader}
      />
    </div>
  );
}
