import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { checkEmailExists, forgotPassword, googleAuthLogin, loginUser, resetPassword, signupUser, wakeBackend } from "../api";
import GenieLogo from "../components/GenieLogo";
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconClock,
  IconEye,
  IconEyeOff,
  IconGoogle,
  IconLock,
  IconShield,
  IconSparkles,
  IconStar,
} from "../components/Icons";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "dairy", "gluten", "soy", "egg", "tree_nut", "shellfish"];
const DIETS = [
  { value: "veg", label: "Veg", dot: "veg", desc: "Pure vegetarian" },
  { value: "jain", label: "Jain", dot: "veg", desc: "No onion/garlic" },
  { value: "eggetarian", label: "Egg", dot: "egg", desc: "Veg + egg" },
  { value: "nonveg", label: "Non-Veg", dot: "nonveg", desc: "All dishes" },
];

const GLASS_EASE = [0.22, 1, 0.36, 1];
const LIQUID_EASE = [0.45, 0.05, 0.15, 1];

export default function AuthPage({ onAuthSuccess }) {
  const prefersReducedMotion = useReducedMotion();

  // Original preserved authentication state
  const [mode, setMode] = useState("login");
  const [signupStep, setSignupStep] = useState(1);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("Indiranagar 100ft Road, Bengaluru");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState(["peanut"]);
  const [budget, setBudget] = useState(500);
  const [cityOpen, setCityOpen] = useState(false);
  const cityRef = useRef(null);
  const [error, setError] = useState("");
  const [duplicateEmailDetected, setDuplicateEmailDetected] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  // Silently wake Render backend when the auth screen opens so login feels instant
  useEffect(() => {
    wakeBackend();
  }, []);

  // Forgot Password / Set Password via 6-digit Email OTP
  const [fpOpen, setFpOpen] = useState(false);
  const [fpStep, setFpStep] = useState(1);
  const [fpEmail, setFpEmail] = useState("");
  const [fpOtp, setFpOtp] = useState("");
  const [fpNewPassword, setFpNewPassword] = useState("");
  const [fpShowPassword, setFpShowPassword] = useState(false);
  const [fpLoading, setFpLoading] = useState(false);
  const [fpError, setFpError] = useState("");
  const [fpNotice, setFpNotice] = useState("");

  const openForgotModal = () => {
    setFpEmail(email.trim());
    setFpOtp("");
    setFpNewPassword("");
    setFpError("");
    setFpNotice("");
    setFpStep(1);
    setFpOpen(true);
  };

  const handleSendResetCode = async (e) => {
    e.preventDefault();
    setFpError("");
    setFpNotice("");
    const target = fpEmail.trim();
    if (!target || !target.includes("@")) {
      setFpError("Please enter a valid email address.");
      return;
    }
    setFpLoading(true);
    try {
      const res = await forgotPassword(target);
      setFpNotice(res.message || "If an account exists for that email, a 6-digit code has been sent.");
      setFpStep(2);
    } catch (err) {
      setFpError(err.message || "Could not send reset code.");
    } finally {
      setFpLoading(false);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    setFpError("");
    setFpNotice("");
    if (!/^\d{6}$/.test(fpOtp.trim())) {
      setFpError("Enter the 6-digit code sent to your email.");
      return;
    }
    if (fpNewPassword.length < 6) {
      setFpError("New password must be at least 6 characters.");
      return;
    }
    setFpLoading(true);
    try {
      const res = await resetPassword({
        email: fpEmail.trim(),
        otp: fpOtp.trim(),
        new_password: fpNewPassword,
      });
      setEmail(fpEmail.trim());
      setPassword("");
      setError("");
      setNotice(res.message || "Password updated. Sign in with your new password.");
      setFpOpen(false);
    } catch (err) {
      setFpError(err.message || "Could not reset password.");
    } finally {
      setFpLoading(false);
    }
  };

  // Coordinated animation state
  const [panelsVisible, setPanelsVisible] = useState(prefersReducedMotion);
  const [showcaseVisible, setShowcaseVisible] = useState(prefersReducedMotion);
  const [contentVisible, setContentVisible] = useState(prefersReducedMotion);
  const [contentDriftX, setContentDriftX] = useState(0);
  const isAnimatingRef = useRef(false);
  const swapTimerRef = useRef(null);
  const revealTimerRef = useRef(null);
  const unlockTimerRef = useRef(null);

  const shellControls = useAnimationControls();
  const sheenControls = useAnimationControls();
  const seamControls = useAnimationControls();
  const curtainControls = useAnimationControls();

  const isSignup = mode === "signup";

  useEffect(() => {
    const handleOutside = (e) => {
      if (cityRef.current && !cityRef.current.contains(e.target)) {
        setCityOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setCityOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
      if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
      if (unlockTimerRef.current) clearTimeout(unlockTimerRef.current);
    };
  }, []);

  // Timeline 1: Initial Liquid Glass Formation Entrance (GPU transform + opacity only, StrictMode-safe)
  useEffect(() => {
    if (prefersReducedMotion) {
      setPanelsVisible(true);
      setShowcaseVisible(true);
      setContentVisible(true);
      shellControls.set({ opacity: 1, scaleX: 1, scaleY: 1 });
      seamControls.set({ scaleY: 1, opacity: 1 });
      curtainControls.set({ opacity: 0, scaleX: 0.5 });
      return;
    }

    let cancelled = false;
    let contentTimer = null;

    const runEntrance = async () => {
      // Single continuous GPU bloom outward from dead center (ZERO mid-animation await pause!)
      shellControls.set({ opacity: 0, scaleX: 0.22, scaleY: 0.26 });
      sheenControls.set({ x: "-120%", opacity: 0 });
      seamControls.set({ scaleY: 0, opacity: 0 });
      curtainControls.set({ opacity: 0, scaleX: 0.5 });

      sheenControls.start({
        x: ["-120%", "130%"],
        opacity: [0, 0.42, 0],
        transition: { duration: 1.15, ease: "easeInOut" },
      });

      await shellControls.start({
        opacity: [0, 1, 1],
        scaleX: [0.22, 1.018, 1],
        scaleY: [0.26, 1.01, 1],
        transition: {
          duration: 1.15,
          times: [0, 0.76, 1],
          ease: GLASS_EASE,
        },
      });
      if (cancelled) return;

      // Internal panes emerge smoothly (light form first, dark floating card right after)
      setPanelsVisible(true);
      setShowcaseVisible(true);
      contentTimer = setTimeout(() => {
        if (cancelled) return;
        setContentVisible(true);
      }, 50);
    };

    runEntrance();
    return () => {
      cancelled = true;
      if (contentTimer) clearTimeout(contentTimer);
    };
  }, [prefersReducedMotion, shellControls, sheenControls, seamControls, curtainControls]);

  const toggleAllergen = (item) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  // Timelines 2 & 3: Clearly Visible, Silky-Smooth 1-Curve Liquid Curtain Morph
  // Forward (Sign in right -> full -> Create account left)
  // Reverse (Create account left -> full -> Sign in right)
  // ALL keyframe arrays have EXACTLY 4 matching entries with times: [0, 0.44, 0.54, 1]
  const switchMode = (next) => {
    if (next === mode || isAnimatingRef.current) return;
    isAnimatingRef.current = true;
    setError("");
    setDuplicateEmailDetected(false);
    setNotice("");
    setSignupStep(1);

    if (prefersReducedMotion) {
      setMode(next);
      isAnimatingRef.current = false;
      return;
    }

    const goingToSignup = next === "signup";
    // Sweep the DARK showcase panel: left -> full -> right (to signup), right -> full -> left (to login)
    const startX = goingToSignup ? "0%" : "50%";
    const endX = goingToSignup ? "50%" : "0%";

    // Fade current text & hide dark card wrapper so its old middle border NEVER peeks through the sweep!
    setContentDriftX(goingToSignup ? 16 : -16);
    setContentVisible(false);
    setShowcaseVisible(false);

    // Hide center seam immediately for the ENTIRE sweep, only reappearing after sweep finishes
    seamControls.set({ opacity: 0 });

    // Place curtain directly over the dark showcase half, glide smoothly -> shrink -> fade
    curtainControls.set({ x: startX, scaleX: 0.5, opacity: 0.52 });
    curtainControls.start({
      x: [startX, "0%", "0%", endX],
      scaleX: [0.5, 1, 1, 0.5],
      opacity: [0.52, 0.86, 0.86, 0.52],
      transition: {
        duration: 0.8,
        times: [0, 0.42, 0.58, 1],
        ease: [0.32, 0.08, 0.14, 1],
      },
    });

    // Soft specular light sweep synchronized across the glass wave
    sheenControls.start({
      x: goingToSignup ? ["-120%", "120%"] : ["120%", "-120%"],
      opacity: [0, 0.28, 0],
      transition: { duration: 0.8, ease: "easeInOut" },
    });

    // Swap mode right at the dead center when the liquid sheet completely masks the container
    swapTimerRef.current = setTimeout(() => {
      setMode(next);
      setContentDriftX(goingToSignup ? 16 : -16);
    }, 390);

    // Reveal the new floating dark card & UI smoothly as the curtain finishes shrinking onto it
    revealTimerRef.current = setTimeout(() => {
      setShowcaseVisible(true);
      curtainControls.start({ opacity: 0, transition: { duration: 0.18, ease: "easeOut" } });
      setContentVisible(true);
    }, 780);

    unlockTimerRef.current = setTimeout(() => {
      isAnimatingRef.current = false;
    }, 960);
  };

  const handleGoogleClick = () => {
    setError("");
    setNotice("");
    const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
    if (!clientId) {
      setNotice("Google Client ID is missing. Add VITE_GOOGLE_CLIENT_ID to frontend/.env and restart Vite.");
      return;
    }
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      setError("Google Sign-In script is still loading. Please try again in a second.");
      return;
    }
    setLoading(true);
    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: "openid email profile",
        callback: async (resp) => {
          if (resp?.error || !resp?.access_token) {
            setLoading(false);
            if (resp?.error && resp.error !== "popup_closed_by_user") {
              setError(`Google sign-in failed (${resp.error}).`);
            }
            return;
          }
          try {
            const data = await googleAuthLogin(
              {
                access_token: resp.access_token,
                city,
                address,
                diet,
                allergens,
                default_budget: Number(budget) || 500,
              },
              {
                onWake: () => setNotice("Waking up server, please wait a moment..."),
              }
            );
            setNotice("");
            onAuthSuccess(data.token, data.user, {
              isNewUser: Boolean(data.is_new_user),
            });
          } catch (err) {
            setNotice("");
            setError(err.message || "Could not complete Google sign-in.");
          } finally {
            setLoading(false);
          }
        },
        error_callback: () => {
          setLoading(false);
        },
      });
      tokenClient.requestAccessToken({ prompt: "select_account" });
    } catch (err) {
      setLoading(false);
      setError(err.message || "Could not launch Google sign-in popup.");
    }
  };

  const isValidEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(val || "").trim());

  const handleNextStep = async () => {
    setError("");
    setDuplicateEmailDetected(false);
    setNotice("");
    const cleanEmail = email.trim();
    if (!name.trim()) {
      setError("Please enter your full name to continue.");
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address (e.g. name@example.com).");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setLoading(true);
    try {
      const check = await checkEmailExists(cleanEmail);
      if (check?.exists) {
        setDuplicateEmailDetected(true);
        setError("An account with this email already exists. Please sign in instead.");
        return;
      }
      setEmail(cleanEmail);
      setSignupStep(2);
    } catch {
      // If check endpoint is momentarily unreachable, proceed and let /api/auth/signup enforce 409
      setEmail(cleanEmail);
      setSignupStep(2);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSignup && signupStep === 1) {
      handleNextStep();
      return;
    }
    setError("");
    setDuplicateEmailDetected(false);
    setNotice("");
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address (e.g. name@example.com).");
      return;
    }
    if (!password || (isSignup && password.length < 6)) {
      setError(
        isSignup
          ? "Password must be at least 6 characters."
          : "Please enter your password."
      );
      return;
    }
    setLoading(true);
    try {
      const wakeOpts = {
        onWake: () => setNotice("Waking up server, please wait a moment..."),
      };
      const data =
        mode === "login"
          ? await loginUser({ email: cleanEmail, password }, wakeOpts)
          : await signupUser(
              {
                email: cleanEmail,
                password,
                name: name.trim(),
                city,
                address: address.trim(),
                diet,
                allergens,
                default_budget: Number(budget) || 500,
              },
              wakeOpts
            );
      setNotice("");
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setNotice("");
      if (isSignup && err?.status === 409) {
        setDuplicateEmailDetected(true);
        setError("An account with this email already exists. Please sign in instead.");
      } else if (!isSignup && err?.status === 401) {
        setError(
          "Invalid email or password. If you created this account with Google, click Continue with Google."
        );
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lg-stage">
      {/* Static ambient radial glows (zero continuous blur/repaint cost = smooth 60fps) */}
      <div className="lg-backdrop" aria-hidden="true">
        <div className="lg-grid-texture" />
        <div className="lg-orb lg-orb-1" />
        <div className="lg-orb lg-orb-2" />
        <div className="lg-orb lg-orb-3" />
      </div>

      {/* Persistent Single Liquid Glass Container */}
      <motion.div
        className={`lg-shell-morph ${isSignup ? "is-signup" : "is-login"}`}
        animate={shellControls}
      >
        <div className="lg-sheen" aria-hidden="true" />
        <motion.div className="lg-sheen-sweep" aria-hidden="true" animate={sheenControls} />
        <motion.div className="lg-center-seam" aria-hidden="true" animate={seamControls} />

        {/* Single Continuous GPU Liquid Curtain Sheet (always left-anchored for unbroken motion) */}
        <motion.div
          className="lg-curtain"
          aria-hidden="true"
          style={{ transformOrigin: "left center" }}
          animate={curtainControls}
        />

        {/* Floating Inset Dark Glass Showcase Card (hidden during sweep so old border never peeks through) */}
        <motion.section
          className="lg-pane lg-showcase-pane"
          style={{ left: isSignup ? "calc(50% + 4px)" : "10px" }}
          initial={false}
          animate={{ opacity: showcaseVisible ? 1 : 0 }}
          transition={{ duration: showcaseVisible ? 0.28 : 0.08, delay: showcaseVisible && !isAnimatingRef.current ? 0.14 : 0, ease: GLASS_EASE }}
        >
          <motion.div
            className="lg-pane-content"
            initial={false}
            animate={{
              opacity: contentVisible ? 1 : 0,
              x: contentVisible ? 0 : contentDriftX,
            }}
            transition={{ duration: 0.32, delay: contentVisible ? 0.12 : 0, ease: GLASS_EASE }}
          >
            <div className="lg-brand-row">
              <div className="lg-brand">
                <div className="brand-mark lg is-genie-logo">
                  <GenieLogo size={42} mode="idle" glow={false} />
                </div>
                <div>
                  <div className="auth-brand-title">Twiggy Genie</div>
                  <div className="auth-brand-tag">AI Food Commerce · MCP</div>
                </div>
              </div>
              <span className="auth-live-pill">
                <span className="auth-live-dot" />
                Live in 6 Cities
              </span>
            </div>

            <div className="lg-hero">
              <h1>
                Order naturally.
                <br />
                <span className="gradient-text">Stay 100% safe</span>
                <br />
                automatically.
              </h1>
              <p>
                Type or speak in English &amp; Hinglish across 120 kitchens and 3,000 dishes. Every
                allergen block, diet check, and confirmation ID is enforced in backend code.
              </p>

              <div className="lg-preview-card">
                <div className="preview-prompt">
                  <span className="preview-avatar">A</span>
                  <span>“Spicy veg under ₹300 in 30 mins, no peanuts”</span>
                </div>

                <div className="preview-trace">
                  <span className="trace-chip safe">
                    <IconCheck size={11} /> Veg verified
                  </span>
                  <span className="trace-chip blocked">
                    <IconShield size={11} /> Peanut blocked
                  </span>
                  <span className="trace-chip neutral">
                    <IconClock size={11} /> 24 min ETA
                  </span>
                </div>

                <div className="lg-preview-dish">
                  <div>
                    <div className="preview-dish-title">
                      <span className="diet-dot veg" />
                      Mysore Masala Dosa
                    </div>
                    <div className="preview-dish-meta">
                      Sweet Corner 85 · <IconStar size={11} /> 4.6
                    </div>
                  </div>
                  <div className="preview-price">₹250</div>
                </div>
              </div>
            </div>

            <div>
              <div className="lg-stats-row">
                <div className="lg-stat-tile">
                  <strong>120</strong>
                  <span>Restaurants</span>
                </div>
                <div className="lg-stat-tile">
                  <strong>3,000+</strong>
                  <span>Curated Dishes</span>
                </div>
                <div className="lg-stat-tile">
                  <strong>0</strong>
                  <span>Safety Violations</span>
                </div>
              </div>
              <div className="lg-trust-foot">
                <IconLock size={13} />
                <span>Code-enforced MCP guardrails · Zero prompt bypasses</span>
              </div>
            </div>
          </motion.div>
        </motion.section>

        {/* Auth Form Panel — enters FIRST in the initial liquid glass stagger */}
        <motion.section
          className="lg-pane lg-form-pane-morph"
          style={{ left: isSignup ? "0%" : "50%" }}
          initial={false}
          animate={{ opacity: panelsVisible ? 1 : 0 }}
          transition={{ duration: 0.28, delay: 0, ease: GLASS_EASE }}
        >
          <motion.div
            className="lg-pane-content lg-form-inner"
            initial={false}
            animate={{
              opacity: contentVisible ? 1 : 0,
              x: contentVisible ? 0 : -contentDriftX,
            }}
            transition={{ duration: 0.32, delay: contentVisible ? 0.03 : 0, ease: GLASS_EASE }}
          >
            <div className="lg-mobile-brand">
              <div className="brand-mark is-genie-logo">
                <GenieLogo size={32} mode="idle" glow={false} />
              </div>
              <strong>Twiggy Genie</strong>
            </div>

            <div className="lg-form-head">
              <h2>
                {mode === "login"
                  ? "Welcome back"
                  : signupStep === 1
                    ? "Join Twiggy Genie"
                    : "Set your safety profile"}
              </h2>
              <p>
                {mode === "login"
                  ? "Sign in to chat with Genie and track live orders."
                  : signupStep === 1
                    ? "Step 1 of 2 · Create your account credentials."
                    : "Step 2 of 2 · Rules enforced across chat & MCP."}
              </p>
            </div>

            {/* Glass Segmented Toggle */}
            <div className="lg-segmented" role="tablist">
              {["login", "signup"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  className={mode === tab ? "active" : ""}
                  onClick={() => switchMode(tab)}
                >
                  {mode === tab && (
                    <span className="lg-segmented-pill" />
                  )}
                  <span className="segmented-label">
                    {tab === "login" ? "Sign in" : "Create account"}
                  </span>
                </button>
              ))}
            </div>

            {isSignup && (
              <div className="lg-step-progress" aria-label={`Step ${signupStep} of 2`}>
                <span className="step-bar active" />
                <span className={`step-bar ${signupStep === 2 ? "active" : ""}`} />
              </div>
            )}

            <form onSubmit={handleSubmit} className="lg-form-body">
              {mode === "login" ? (
                  <motion.div
                    key="lg-login"
                    className="stack-md"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: GLASS_EASE }}
                  >
                    <label className="lg-field">
                      <span>Email address</span>
                      <input
                        required
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </label>

                    <div className="lg-field">
                      <span className="lg-field-label-row">
                        <label htmlFor="login-password">Password</label>
                        <button
                          type="button"
                          className="lg-forgot-link"
                          onClick={openForgotModal}
                        >
                          Forgot password?
                        </button>
                      </span>
                      <div className="input-with-action">
                        <input
                          id="login-password"
                          required
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                        />
                        <button
                          type="button"
                          className="lg-eye-btn"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setShowPassword((s) => !s);
                          }}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : signupStep === 1 ? (
                  <motion.div
                    key="lg-signup-1"
                    className="stack-md"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: GLASS_EASE }}
                  >
                    <label className="lg-field">
                      <span>Full name</span>
                      <input
                        required
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Priya Sharma"
                      />
                    </label>

                    <label className="lg-field">
                      <span>Email address</span>
                      <input
                        required
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="priya@example.com"
                      />
                    </label>

                    <label className="lg-field">
                      <span>Password</span>
                      <div className="input-with-action">
                        <input
                          required
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                        />
                        <button
                          type="button"
                          className="lg-eye-btn"
                          onClick={() => setShowPassword((s) => !s)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                        </button>
                      </div>
                    </label>
                  </motion.div>
                ) : (
                  <motion.div
                    key="lg-signup-2"
                    className="stack-md"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: GLASS_EASE }}
                  >
                    <div className="grid-2">
                      <div className="lg-field">
                        <span>City</span>
                        <div className="lg-select-wrap" ref={cityRef}>
                          <button
                            type="button"
                            className={`lg-select-trigger ${cityOpen ? "open" : ""}`}
                            onClick={() => setCityOpen((o) => !o)}
                            aria-haspopup="listbox"
                            aria-expanded={cityOpen}
                          >
                            <span>{city}</span>
                            <svg
                              className={`lg-select-chevron ${cityOpen ? "open" : ""}`}
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M6 9l6 6 6-6" />
                            </svg>
                          </button>
                          <AnimatePresence>
                            {cityOpen && (
                              <motion.ul
                                className="lg-select-menu"
                                role="listbox"
                                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                                transition={{ duration: 0.14 }}
                              >
                                {CITIES.map((c) => (
                                  <li key={c} role="option" aria-selected={city === c}>
                                    <button
                                      type="button"
                                      className={`lg-select-option ${city === c ? "selected" : ""}`}
                                      onClick={() => {
                                        setCity(c);
                                        setCityOpen(false);
                                      }}
                                    >
                                      <span>{c}</span>
                                      {city === c && <IconCheck size={13} />}
                                    </button>
                                  </li>
                                ))}
                              </motion.ul>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      <label className="lg-field">
                        <span>Budget cap (₹)</span>
                        <div className="lg-budget-stepper">
                          <span className="lg-budget-prefix">₹</span>
                          <input
                            type="number"
                            className="lg-budget-input"
                            min={50}
                            max={50000}
                            step={50}
                            value={budget}
                            onChange={(e) => setBudget(e.target.value)}
                          />
                          <div className="lg-budget-btns">
                            <button
                              type="button"
                              aria-label="Decrease budget"
                              onClick={() =>
                                setBudget((b) => Math.max(50, (Number(b) || 500) - 50))
                              }
                            >
                              −
                            </button>
                            <button
                              type="button"
                              aria-label="Increase budget"
                              onClick={() =>
                                setBudget((b) => Math.min(50000, (Number(b) || 500) + 50))
                              }
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </label>
                    </div>

                    <div className="lg-field">
                      <div className="lg-field-label-row">
                        <span>Diet preference</span>
                        <span className="lg-field-hint">Strictest tier · higher includes lower</span>
                      </div>
                      <div className="lg-diet-grid">
                        {DIETS.map((d) => (
                          <button
                            key={d.value}
                            type="button"
                            className={`lg-diet-card ${diet === d.value ? "active" : ""}`}
                            onClick={() => setDiet(d.value)}
                          >
                            <span className={`diet-dot ${d.dot}`} />
                            <div>
                              <strong>{d.label}</strong>
                              <span>{d.desc}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="lg-field">
                      <span>Delivery address</span>
                      <input
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                    </label>

                    <div className="lg-field">
                      <span>Allergens to strictly block</span>
                      <div className="chip-grid">
                        {ALLERGENS.map((item) => (
                          <button
                            type="button"
                            key={item}
                            className={`lg-allergen-chip ${allergens.includes(item) ? "active" : ""}`}
                            onClick={() => toggleAllergen(item)}
                          >
                            {item.replace("_", " ")}
                          </button>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}
              <AnimatePresence>
                {error && (
                  <motion.div
                    className="lg-alert error"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                  >
                    <IconAlert size={15} />
                    <div className="auth-alert-body">
                      <span>{error}</span>
                      {duplicateEmailDetected && (
                        <button
                          type="button"
                          className="auth-inline-cta"
                          onClick={() => switchMode("login")}
                        >
                          Sign in instead →
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
                {notice && (
                  <motion.div
                    className="lg-alert info"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                  >
                    <IconShield size={15} />
                    <span>{notice}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="auth-submit-row">
                {isSignup && signupStep === 2 && (
                  <button
                    type="button"
                    className="lg-btn-ghost"
                    onClick={() => {
                      setSignupStep(1);
                      setError("");
                    }}
                  >
                    <IconArrowLeft size={15} /> Back
                  </button>
                )}
                <button
                  type="submit"
                  className="lg-btn-primary"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="spinner-btn" />
                      Please wait...
                    </>
                  ) : mode === "login" ? (
                    <>
                      Sign in
                      <IconArrowRight size={16} />
                    </>
                  ) : signupStep === 1 ? (
                    <>
                      Continue
                      <IconArrowRight size={16} />
                    </>
                  ) : (
                    <>
                      Create account &amp; start
                      <IconCheck size={16} />
                    </>
                  )}
                </button>
              </div>
            </form>

            {!(isSignup && signupStep === 2) && (
              <>
                <div className="lg-divider">
                  <span>or</span>
                </div>

                <button
                  type="button"
                  className="lg-btn-google"
                  onClick={handleGoogleClick}
                >
                  <IconGoogle size={16} />
                  <span>{mode === "login" ? "Sign in with Google" : "Sign up with Google"}</span>
                </button>
              </>
            )}

            {isSignup && (
              <p className="lg-mode-switch-prompt">
                Already have an account?{" "}
                <button
                  type="button"
                  className="lg-forgot-link"
                  onClick={() => switchMode("login")}
                >
                  Sign in
                </button>
              </p>
            )}

            <div className="lg-form-foot">
              <IconShield size={12} />
              <span>PBKDF2 · HS256 JWT · Server-side safety guardrails</span>
            </div>
          </motion.div>
        </motion.section>
      </motion.div>

      <AnimatePresence>
        {fpOpen && (
          <motion.div
            className="logout-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => !fpLoading && setFpOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="fp-modal-title"
          >
            <motion.div
              className="logout-card fp-modal-card"
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="fp-icon-ring">
                <IconLock size={22} />
              </div>

              <h2 id="fp-modal-title">
                {fpStep === 1 ? "Reset your password" : "Enter 6-digit code"}
              </h2>
              <p className="logout-sub">
                {fpStep === 1
                  ? "Works for email & password accounts and Google Sign-In users setting a password for the first time."
                  : `We sent a 6-digit verification code to ${fpEmail.trim()}. It expires in 10 minutes.`}
              </p>

              {fpError && (
                <div className="lg-alert error" style={{ width: "100%", marginBottom: 14, textAlign: "left" }}>
                  <IconAlert size={15} />
                  <span>{fpError}</span>
                </div>
              )}
              {fpNotice && fpStep === 2 && (
                <div className="lg-alert" style={{ width: "100%", marginBottom: 14, textAlign: "left", background: "rgba(16, 185, 129, 0.12)", borderColor: "rgba(52, 211, 153, 0.32)", color: "#a7f3d0" }}>
                  <IconCheck size={15} />
                  <span>{fpNotice}</span>
                </div>
              )}

              {fpStep === 1 ? (
                <form className="fp-form" onSubmit={handleSendResetCode}>
                  <label className="lg-field" style={{ textAlign: "left" }}>
                    <span>Email address</span>
                    <input
                      required
                      type="email"
                      autoFocus
                      value={fpEmail}
                      onChange={(e) => setFpEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </label>
                  <div className="logout-actions" style={{ marginTop: 18 }}>
                    <button
                      type="button"
                      className="btn secondary lg full"
                      onClick={() => setFpOpen(false)}
                      disabled={fpLoading}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn primary lg full"
                      disabled={fpLoading}
                    >
                      {fpLoading ? "Sending…" : "Send code"}
                    </button>
                  </div>
                </form>
              ) : (
                <form className="fp-form" onSubmit={handleConfirmReset}>
                  <label className="lg-field" style={{ textAlign: "left" }}>
                    <span>6-digit code</span>
                    <input
                      required
                      inputMode="numeric"
                      maxLength={6}
                      autoFocus
                      value={fpOtp}
                      onChange={(e) => setFpOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="123456"
                      className="fp-otp-input"
                    />
                  </label>

                  <div className="lg-field" style={{ textAlign: "left", marginTop: 12 }}>
                    <label htmlFor="fp-new-password">New password</label>
                    <div className="input-with-action">
                      <input
                        id="fp-new-password"
                        required
                        type={fpShowPassword ? "text" : "password"}
                        minLength={6}
                        value={fpNewPassword}
                        onChange={(e) => setFpNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                      />
                      <button
                        type="button"
                        className="lg-eye-btn"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setFpShowPassword((s) => !s);
                        }}
                        aria-label={fpShowPassword ? "Hide password" : "Show password"}
                      >
                        {fpShowPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="logout-actions" style={{ marginTop: 18 }}>
                    <button
                      type="button"
                      className="btn secondary lg full"
                      onClick={() => { setFpStep(1); setFpError(""); }}
                      disabled={fpLoading}
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      className="btn primary lg full"
                      disabled={fpLoading}
                    >
                      {fpLoading ? "Updating…" : "Set password"}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
