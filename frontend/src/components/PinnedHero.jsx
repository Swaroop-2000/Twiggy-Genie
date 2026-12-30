import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  IconArrowRight,
  IconClock,
  IconFlame,
  IconStar,
} from "./Icons";

gsap.registerPlugin(ScrollTrigger);

const DEPTH_PARTICLES = [
  { x: -36, y: -28, size: 7, rot: 45, color: "rgba(245, 193, 108, 0.72)" },
  { x: 34, y: -32, size: 6, rot: -35, color: "rgba(249, 93, 31, 0.68)" },
  { x: -40, y: 12, size: 5, rot: 120, color: "rgba(52, 211, 153, 0.58)" },
  { x: 38, y: 18, size: 8, rot: -70, color: "rgba(245, 193, 108, 0.6)" },
  { x: -16, y: -40, size: 5, rot: 15, color: "rgba(255, 224, 180, 0.62)" },
  { x: 20, y: 34, size: 6, rot: 85, color: "rgba(249, 93, 31, 0.58)" },
];

function pad3(n) {
  return String(n).padStart(3, "0");
}

function drawCoverFrame(canvas, img, cfg = {}) {
  if (!canvas || !img || !img.complete || !img.naturalWidth) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cw = canvas.width;
  const ch = canvas.height;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;

  // Fill pure #0b0d13 background before painting so edges blend seamlessly
  ctx.fillStyle = "#0b0d13";
  ctx.fillRect(0, 0, cw, ch);

  const cropScale = cfg.cropScale ?? 1.12;
  const cropX = cfg.cropX ?? 0.5;
  const cropY = cfg.cropY ?? 0.48;

  // Dish-specific crop cleanly centers the vessel & trims corner sparkle outside the radial mask
  const scale = Math.max(cw / iw, ch / ih) * cropScale;
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = (cw - dw) * cropX;
  const dy = (ch - dh) * cropY;
  ctx.drawImage(img, dx, dy, dw, dh);
}

/**
 * Phase 1 — Pinned GSAP ScrollTrigger Hero Stage (Final Cinematic Polish)
 * - All 6 dishes render 84-frame WebP sequences scrubbed frame-by-frame on HiDPI <canvas>
 *   with dish-specific framing, deliberate peak holds, dirty-checked painting,
 *   prioritized frame preloading, and synchronized typography/halo transitions.
 */
export default function PinnedHero({
  dishes,
  ready,
  onAddDish,
  onNavigate,
}) {
  const containerRef = useRef(null);
  const progressBarRef = useRef(null);
  const stRef = useRef(null);
  const canvasRefs = useRef({});
  const seqCacheRef = useRef({});
  const activeFrameRef = useRef({});
  const lastDrawnRef = useRef({});
  const targetFrameRef = useRef({});
  const rafRef = useRef(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const activeIdxRef = useRef(0);
  activeIdxRef.current = activeIdx;

  const count = dishes.length;
  const seqSignature = dishes.map((d) => `${d.key}:${d.sequence?.count || 0}`).join("|");
  const dishesRef = useRef(dishes);
  dishesRef.current = dishes;

  // Prioritized, decode-verified WebP preloading (stable key prevents Neon fetch re-renders from cancelling!)
  useEffect(() => {
    let cancelled = false;
    const list = dishesRef.current;

    list.forEach((d) => {
      if (!d.sequence) return;
      if (!seqCacheRef.current[d.key]) {
        seqCacheRef.current[d.key] = new Array(d.sequence.count);
        activeFrameRef.current[d.key] = 0;
        lastDrawnRef.current[d.key] = -1;
      }
    });

    const loadFrame = (d, idx) =>
      new Promise((resolve) => {
        if (cancelled) return resolve();
        const arr = seqCacheRef.current[d.key];
        if (!arr) return resolve();
        if (arr[idx]?.complete && arr[idx]?.naturalWidth) return resolve();
        if (arr[idx]) return resolve();

        const img = new Image();
        img.decoding = "async";
        img.src = `${d.sequence.basePath}${pad3(idx + 1)}${d.sequence.ext}`;
        arr[idx] = img;

        const finish = () => {
          if (cancelled) return resolve();
          img._ready = true;
          const cur = activeFrameRef.current[d.key] ?? 0;
          if (idx === cur || (cur === 0 && idx === 0 && lastDrawnRef.current[d.key] === -1)) {
            drawCoverFrame(canvasRefs.current[d.key], img, d.stageConfig || {});
            lastDrawnRef.current[d.key] = idx;
          }
          resolve();
        };

        img.onload = () => {
          if (typeof img.decode === "function") {
            img.decode().then(finish).catch(finish);
          } else {
            finish();
          }
        };
        img.onerror = () => resolve();
      });

    // Step 1: prioritize dish 0 (Biriyani) frame_001 FIRST so hero paints instantaneously,
    // then fetch frame_001 for dishes 1..5, then stream remaining sequence frames gently.
    (async () => {
      if (list[0]?.sequence) {
        await loadFrame(list[0], 0);
      }
      if (cancelled) return;

      await Promise.all(
        list.slice(1).map((d) => (d.sequence ? loadFrame(d, 0) : Promise.resolve()))
      );
      if (cancelled) return;

      // Stream remaining frames prioritizing whichever dish the user is currently viewing
      const nextIdx = new Array(list.length).fill(1);
      const batchSize = 12;
      while (!cancelled) {
        const curDish = Math.min(list.length - 1, Math.max(0, activeIdxRef.current));
        let pickIdx = -1;
        if (list[curDish]?.sequence && nextIdx[curDish] < list[curDish].sequence.count) {
          pickIdx = curDish;
        } else {
          for (let i = 0; i < list.length; i++) {
            if (list[i]?.sequence && nextIdx[i] < list[i].sequence.count) {
              pickIdx = i;
              break;
            }
          }
        }
        if (pickIdx < 0) break;
        const d = list[pickIdx];
        const start = nextIdx[pickIdx];
        const end = Math.min(d.sequence.count, start + batchSize);
        nextIdx[pickIdx] = end;
        const batch = [];
        for (let j = start; j < end; j++) {
          batch.push(loadFrame(d, j));
        }
        await Promise.all(batch);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [seqSignature]);

  // Keep canvas crisp without excessive 2x DPR overdraw on 960px WebP sequences
  useEffect(() => {
    const sizeCanvases = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      dishes.forEach((d) => {
        const canvas = canvasRefs.current[d.key];
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(360, Math.round((rect.width || 760) * dpr));
        const h = Math.max(270, Math.round((rect.height || 570) * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          const frames = seqCacheRef.current[d.key];
          const cur = activeFrameRef.current[d.key] ?? 0;
          if (frames && frames[cur]) {
            drawCoverFrame(canvas, frames[cur], d.stageConfig);
            lastDrawnRef.current[d.key] = cur;
          }
        }
      });
    };
    sizeCanvases();
    window.addEventListener("resize", sizeCanvases);
    return () => window.removeEventListener("resize", sizeCanvases);
  }, [ready, dishes]);

  useLayoutEffect(() => {
    if (!ready || !containerRef.current || count === 0) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      const seqLayers = gsap.utils.toArray(".ph-seq-layer");
      const settledImgs = gsap.utils.toArray(".ph-settled-layer");
      const midImgs = gsap.utils.toArray(".ph-mid-layer");
      const explodedImgs = gsap.utils.toArray(".ph-exploded-layer");
      const words = gsap.utils.toArray(".ph-bg-word-layer");
      const infos = gsap.utils.toArray(".ph-info-layer");
      const halos = gsap.utils.toArray(".ph-halo-layer");
      const particleGroups = gsap.utils.toArray(".ph-particle-group");

      dishes.forEach((d, i) => {
        const hasSeq = Boolean(d.sequence);
        const cfg = d.stageConfig || {};
        const dScale = cfg.displayScale ?? 1.06;
        const dOffsetY = cfg.offsetY ?? 0;
        if (seqLayers[i]) {
          gsap.set(seqLayers[i], {
            opacity: hasSeq && i === 0 ? 1 : 0,
            scale: i === 0 ? dScale : dScale * 0.88,
            y: i === 0 ? dOffsetY : dOffsetY + 72,
            zIndex: i * 3 + 4,
          });
        }
        if (settledImgs[i]) {
          gsap.set(settledImgs[i], {
            opacity: !hasSeq && i === 0 ? 1 : 0,
            scale: i === 0 ? 1 : 0.84,
            y: i === 0 ? 0 : 85,
            rotation: i === 0 ? 0 : i % 2 === 0 ? -6 : 6,
            zIndex: i * 3 + 2,
          });
        }
        if (midImgs[i]) {
          gsap.set(midImgs[i], { opacity: 0, scale: 0.94, y: 16, zIndex: i * 3 + 3 });
        }
        if (explodedImgs[i]) {
          gsap.set(explodedImgs[i], {
            opacity: 0,
            scale: 0.92,
            y: 22,
            rotation: i % 2 === 0 ? -3 : 3,
            zIndex: i * 3 + 4,
          });
        }
      });

      words.forEach((el, i) => {
        gsap.set(el, {
          opacity: i === 0 ? 1 : 0,
          xPercent: i === 0 ? 0 : 14,
          scale: i === 0 ? 1 : 0.94,
        });
      });

      infos.forEach((el, i) => {
        gsap.set(el, {
          opacity: i === 0 ? 1 : 0,
          y: i === 0 ? 0 : 28,
          pointerEvents: i === 0 ? "auto" : "none",
        });
      });

      halos.forEach((el, i) => {
        gsap.set(el, { opacity: i === 0 ? 0.82 : 0, scale: i === 0 ? 0.98 : 0.7 });
      });

      particleGroups.forEach((grp) => gsap.set(grp, { opacity: 0 }));

      // Paint nearest decoded/loaded frame with dirty-check (never leaves canvas blank)
      const renderExactOrNearest = (dish, idx) => {
        const dishKey = dish.key;
        const frames = seqCacheRef.current[dishKey];
        const canvas = canvasRefs.current[dishKey];
        if (!frames || !canvas) return;
        const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(idx)));
        activeFrameRef.current[dishKey] = clamped;
        if (lastDrawnRef.current[dishKey] === clamped) return;

        let img = frames[clamped];
        let drawnIdx = clamped;
        if (!img || !img.complete || !img.naturalWidth) {
          for (let offset = 1; offset < frames.length; offset++) {
            const back = frames[clamped - offset];
            if (back && back.complete && back.naturalWidth) {
              img = back;
              drawnIdx = clamped - offset;
              break;
            }
            const fwd = frames[clamped + offset];
            if (fwd && fwd.complete && fwd.naturalWidth) {
              img = fwd;
              drawnIdx = clamped + offset;
              break;
            }
          }
        }
        if (img && img.complete && img.naturalWidth) {
          drawCoverFrame(canvas, img, dish.stageConfig);
          lastDrawnRef.current[dishKey] = drawnIdx;
        }
      };

      // Smooth rAF catch-up so fast scrolls or lag spikes glide through EVERY intermediate frame
      const tickCatchUp = () => {
        let needsMore = false;
        const list = dishesRef.current;
        for (let i = 0; i < list.length; i++) {
          const d = list[i];
          if (!d.sequence) continue;
          const target = targetFrameRef.current[d.key];
          if (target == null) continue;
          const current = lastDrawnRef.current[d.key] < 0 ? 0 : lastDrawnRef.current[d.key];
          const diff = target - current;
          if (diff === 0) continue;

          // Step smoothly (max 2 frames per tick) so every intermediate stage glides through without skipping
          const maxStep = Math.abs(diff) > 32 ? 3 : 2;
          const next = current + Math.sign(diff) * Math.min(Math.abs(diff), maxStep);
          const beforeDrawn = lastDrawnRef.current[d.key];
          renderExactOrNearest(d, next);
          const afterDrawn = lastDrawnRef.current[d.key];
          // Stop spinning if target frame isn't loaded yet (avoids 60fps redrawing frame 0)
          if (afterDrawn !== beforeDrawn && afterDrawn !== target) needsMore = true;
        }
        if (needsMore) {
          rafRef.current = window.requestAnimationFrame(tickCatchUp);
        } else {
          rafRef.current = null;
        }
      };

      const paintSequenceFrame = (dish, targetFrameIdx) => {
        const frames = seqCacheRef.current[dish.key];
        if (!frames) return;
        const clamped = Math.max(0, Math.min(frames.length - 1, Math.round(targetFrameIdx)));
        targetFrameRef.current[dish.key] = clamped;
        activeFrameRef.current[dish.key] = clamped;
        if (!rafRef.current) {
          rafRef.current = window.requestAnimationFrame(tickCatchUp);
        }
      };

      const UNIT = 2.2;
      const tl = gsap.timeline({
        defaults: { ease: "power2.inOut" },
        scrollTrigger: {
          trigger: containerRef.current,
          start: "top top",
          end: () => `+=${count * Math.round(window.innerHeight * 1.75)}`,
          pin: true,
          scrub: 0.26,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          refreshPriority: 10,
          onLeave: () => {
            if (rafRef.current) {
              window.cancelAnimationFrame(rafRef.current);
              rafRef.current = null;
            }
          },
          onUpdate: (self) => {
            if (progressBarRef.current) {
              gsap.set(progressBarRef.current, { scaleX: self.progress });
            }
            const idx = Math.min(
              count - 1,
              Math.max(0, Math.floor(self.progress * count))
            );
            setActiveIdx((prev) => (prev === idx ? prev : idx));
          },
        },
      });

      stRef.current = tl.scrollTrigger;

      for (let i = 0; i < count; i++) {
        const base = i * UNIT;
        const dish = dishes[i];
        const cfg = dish.stageConfig || {};
        const dScale = cfg.displayScale ?? 1.06;
        const dOffsetY = cfg.offsetY ?? 0;
        const outDir = i % 2 === 0 ? -1 : 1;

        if (dish.sequence) {
          // ---- 84-FRAME WEBP CANVAS SCRUB WITH DELIBERATE PEAK HOLD ----
          const proxy = { frame: 0 };
          tl.to(
            proxy,
            {
              frame: dish.sequence.count - 1,
              duration: 1.24,
              ease: "power1.inOut",
              onUpdate: () => paintSequenceFrame(dish, proxy.frame),
            },
            base
          );
          // Subtle living presence & bloom through the peak explosion
          tl.to(
            seqLayers[i],
            {
              scale: dScale * 1.045,
              y: dOffsetY - 8,
              duration: 0.34,
              ease: "sine.inOut",
            },
            base + 1.18
          );
          tl.to(halos[i], { opacity: 1, scale: 1.18, duration: 1.2, ease: "sine.inOut" }, base + 0.12);
          tl.to(words[i], { scale: 1.055, xPercent: outDir * 2.5, duration: 1.38, ease: "sine.inOut" }, base + 0.12);
        } else {
          // ---- FALLBACK MULTI-STAGE FOR DISHES 02..06 (UNTIL THEIR MP4s ARE PROVIDED) ----
          tl.to(
            settledImgs[i],
            { scale: 1.045, y: -6, duration: 0.24, ease: "sine.inOut" },
            base + 0.08
          );
          tl.to(
            settledImgs[i],
            { opacity: 0, scale: 1.07, y: -10, duration: 0.42, ease: "power2.in" },
            base + 0.32
          );
          tl.fromTo(
            explodedImgs[i],
            { opacity: 0, scale: 0.9, y: 20, rotation: outDir * 3 },
            { opacity: 1, scale: 1.09, y: -8, rotation: 0, duration: 0.48, ease: "power3.out" },
            base + 0.38
          );
          tl.to(halos[i], { opacity: 1, scale: 1.22, duration: 0.42 }, base + 0.62);
          const dots = particleGroups[i]?.querySelectorAll(".ph-p-dot") || [];
          tl.fromTo(particleGroups[i], { opacity: 0 }, { opacity: 1, duration: 0.2 }, base + 0.56);
          dots.forEach((dot, pIdx) => {
            const cfg = DEPTH_PARTICLES[pIdx % DEPTH_PARTICLES.length];
            tl.fromTo(
              dot,
              { x: cfg.x * 0.2, y: cfg.y * 0.2, scale: 0.35, opacity: 0, rotation: 0 },
              {
                x: cfg.x * 1.9,
                y: cfg.y * 1.9 - 12,
                scale: 1.28,
                opacity: 0.95,
                rotation: cfg.rot * 2.2,
                duration: 0.52,
                ease: "power2.out",
              },
              base + 0.56
            );
          });
          tl.to(words[i], { scale: 1.055, duration: 0.46, ease: "sine.inOut" }, base + 0.56);

          const reasm = base + 1.18;
          dots.forEach((dot, pIdx) => {
            const cfg = DEPTH_PARTICLES[pIdx % DEPTH_PARTICLES.length];
            tl.to(
              dot,
              { x: cfg.x * 0.35, y: cfg.y * 0.35, scale: 0.4, opacity: 0, rotation: 0, duration: 0.34, ease: "power2.in" },
              reasm
            );
          });
          tl.to(explodedImgs[i], { scale: 0.96, y: 4, duration: 0.32, ease: "power2.inOut" }, reasm);
          tl.to(halos[i], { opacity: 0.82, scale: 1.0, duration: 0.32 }, reasm);
          tl.to(words[i], { scale: 1, duration: 0.32 }, reasm);
        }

        // ---- SYNCHRONIZED HAND-OFF TO NEXT DISH ----
        if (i < count - 1) {
          const handoff = base + 1.58;
          const outEl = dish.sequence ? seqLayers[i] : explodedImgs[i];
          tl.to(
            outEl,
            { opacity: 0, y: dOffsetY - 68, scale: dScale * 0.9, duration: 0.46, ease: "power2.in" },
            handoff
          );
          if (!dish.sequence) {
            tl.to(particleGroups[i], { opacity: 0, duration: 0.18 }, handoff);
          }
          tl.to(
            words[i],
            { opacity: 0, xPercent: -14, scale: 0.95, duration: 0.44, ease: "power2.in" },
            handoff
          );
          tl.to(
            infos[i],
            { opacity: 0, y: -22, pointerEvents: "none", duration: 0.34, ease: "power2.in" },
            handoff
          );
          tl.to(halos[i], { opacity: 0, scale: 1.28, duration: 0.42 }, handoff);

          const nextDish = dishes[i + 1];
          const nextCfg = nextDish.stageConfig || {};
          const nextScale = nextCfg.displayScale ?? 1.06;
          const nextOffsetY = nextCfg.offsetY ?? 0;
          const inEl = nextDish.sequence ? seqLayers[i + 1] : settledImgs[i + 1];
          tl.fromTo(
            inEl,
            { opacity: 0, y: nextOffsetY + 76, scale: nextScale * 0.88 },
            { opacity: 1, y: nextOffsetY, scale: nextScale, duration: 0.5, ease: "power3.out" },
            handoff + 0.1
          );
          tl.fromTo(
            words[i + 1],
            { opacity: 0, xPercent: 14, scale: 0.94 },
            { opacity: 1, xPercent: 0, scale: 1, duration: 0.48, ease: "power3.out" },
            handoff + 0.1
          );
          tl.fromTo(
            infos[i + 1],
            { opacity: 0, y: 24, pointerEvents: "none" },
            { opacity: 1, y: 0, pointerEvents: "auto", duration: 0.46, ease: "power3.out" },
            handoff + 0.12
          );
          tl.fromTo(
            halos[i + 1],
            { opacity: 0, scale: 0.74 },
            { opacity: 0.82, scale: 0.98, duration: 0.48, ease: "power2.out" },
            handoff + 0.1
          );
        } else {
          // Graceful unpin ease from Mango Lassi into Dal Makhani storytelling
          const settleOut = base + 1.66;
          tl.to(seqLayers[i], { scale: dScale * 0.98, y: dOffsetY - 18, duration: 0.42, ease: "power1.out" }, settleOut);
          tl.to(halos[i], { opacity: 0.38, scale: 1.04, duration: 0.42, ease: "power1.out" }, settleOut);
          tl.to(words[i], { opacity: 0.08, duration: 0.42, ease: "power1.out" }, settleOut);
        }
      }
    }, containerRef);

    return () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      stRef.current = null;
      ctx.revert();
    };
  }, [ready, count, seqSignature]);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    }, 80);
    return () => clearTimeout(t);
  }, [ready]);

  const jumpToDish = (idx) => {
    const st = stRef.current;
    if (!st || count <= 1) return;
    const targetY = st.start + (idx / count) * (st.end - st.start) + 40;
    window.scrollTo({ top: targetY, behavior: "smooth" });
  };

  if (!dishes.length) return null;

  const activeDish = dishes[activeIdx] || dishes[0];

  return (
    <section ref={containerRef} className="ph-stage" aria-label="Featured Dish Showcase">
      <div className="ph-vignette" aria-hidden="true" />

      {dishes.map((d) => (
        <div
          key={`halo-${d.key}`}
          className={`ph-halo-layer ph-halo-${d.key}`}
          aria-hidden="true"
        />
      ))}

      <div className="ph-word-rail" aria-hidden="true">
        {dishes.map((d) => (
          <div key={`word-${d.key}`} className="ph-bg-word-layer">
            {d.bigWord}
          </div>
        ))}
      </div>

      <div className="ph-inner">
        <div className="ph-info-col">
          <div className="ph-info-stack">
            {dishes.map((item, idx) => (
              <div key={`info-${item.key}`} className="ph-info-layer">
                <div className="ph-index-row">
                  <span className="ph-index-num">{String(idx + 1).padStart(2, "0")}</span>
                  <span className="ph-eyebrow">{item.eyebrow}</span>
                </div>

                <h1 className="ph-dish-title">{item.title}</h1>
                <p className="ph-dish-desc">{item.desc}</p>

                <div className="ph-meta-row">
                  <span className="ph-price">₹{item.price}</span>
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
                  <div className="ph-kitchen">
                    Live at <strong>{item.restaurantName}</strong>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="ph-visual-col">
          <div className="ph-plate-stack ph-plate-wide">
            {dishes.map((d) => (
              <React.Fragment key={`imgs-${d.key}`}>
                {/* Dedicated GPU Canvas for real frame-by-frame WebP sequences (01 Dum Biryani!) */}
                <div className="ph-dish-layer ph-seq-layer">
                  {d.sequence && (
                    <>
                      <img
                        src={`${d.sequence.basePath}001${d.sequence.ext}`}
                        alt=""
                        aria-hidden="true"
                        className="ph-seq-poster"
                        fetchPriority={d.key === dishes[0]?.key ? "high" : "auto"}
                        decoding="async"
                      />
                      <canvas
                        ref={(el) => {
                          if (el) canvasRefs.current[d.key] = el;
                        }}
                        className="ph-seq-canvas"
                        aria-label={d.title}
                      />
                    </>
                  )}
                </div>

                {/* Fallback layers for dishes without MP4 sequence yet */}
                <div className="ph-dish-layer ph-settled-layer">
                  {!d.sequence && (
                    <img
                      src={d.image}
                      alt={d.title}
                      className="ph-dish-img-seamless"
                      decoding="async"
                    />
                  )}
                </div>
                <div className="ph-dish-layer ph-mid-layer" />
                <div className="ph-dish-layer ph-exploded-layer">
                  {!d.sequence && (
                    <img
                      src={d.explodedImage || d.image}
                      alt={`${d.title} exploded ingredients`}
                      className="ph-dish-img-seamless"
                      decoding="async"
                    />
                  )}
                </div>
              </React.Fragment>
            ))}

            {dishes.map((d) => (
              <div
                key={`pts-${d.key}`}
                className="ph-particle-group"
                aria-hidden="true"
              >
                {!d.sequence &&
                  DEPTH_PARTICLES.map((p, pIdx) => (
                    <span
                      key={pIdx}
                      className="ph-p-dot"
                      style={{
                        width: `${p.size}px`,
                        height: `${p.size}px`,
                        background: p.color,
                        transform: `translate(${p.x}%, ${p.y}%) rotate(${p.rot}deg)`,
                      }}
                    />
                  ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {activeDish && (
        <div className="ph-actions-bottom">
          {activeDish.dishId ? (
            <button
              type="button"
              className="sc-btn-primary"
              onClick={() => onAddDish(activeDish.rawDish)}
            >
              Add to Cart · ₹{activeDish.price}
              <IconArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="sc-btn-primary"
              onClick={() => onNavigate("chat")}
            >
              Ask Genie
              <IconArrowRight size={15} />
            </button>
          )}
          <button
            type="button"
            className="sc-btn-ghost"
            onClick={() => onNavigate("explore")}
          >
            To the menu →
          </button>
        </div>
      )}

      <div className="ph-bottom-rail">
        <span className="ph-scroll-hint">
          {activeIdx < count - 1
            ? "Scroll to transform & explore ↓"
            : "Keep scrolling for Dal Makhani story ↓"}
        </span>

        <div className="ph-dots" role="tablist" aria-label="Featured dishes">
          {dishes.map((d, i) => (
            <button
              key={`dot-${d.key}`}
              type="button"
              role="tab"
              aria-selected={i === activeIdx}
              className={`ph-dot-btn ${i === activeIdx ? "active" : ""}`}
              onClick={() => jumpToDish(i)}
            >
              <span className="ph-dot-num">{String(i + 1).padStart(2, "0")}</span>
              <span className="ph-dot-name">{d.bigWord}</span>
            </button>
          ))}
        </div>

        <div className="ph-progress-track" aria-hidden="true">
          <div ref={progressBarRef} className="ph-progress-fill" />
        </div>
      </div>
    </section>
  );
}
