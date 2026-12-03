/* ==========================================================================
   AI Simple — Outlier Lab Core State, Strict Workspace Isolation & Router
   Exposes window.OL for video_studio.js, chief_of_staff.js, and tools.js
   ========================================================================== */
(function () {
  "use strict";

  const LS_WORKSPACES = "ol_v2_workspaces";
  const LS_ACTIVE_WS = "ol_v2_active_ws";
  const LS_THEME = "ol_v2_theme";
  const LS_SIDEBAR_COLLAPSED = "ol_v2_sidebar_collapsed";
  const LS_BRAIN_PREFIX = "ol_v2_brain_";
  const LS_SINGLE_VIDEOS = "ol_v2_single_videos";

  // ------------------------------------------------------------------------
  // Constants: Offer Modalities (22 exact modalities across S / A / B / C)
  // ------------------------------------------------------------------------
  const OFFER_MODALITIES = {
    S: [
      "Done For You",
      "Software",
      "1-on-1 coaching",
      "Reseller License",
      "Live Event",
    ],
    A: [
      "Community",
      "Group coaching",
      "Critique",
      "Templates",
      "Certification",
    ],
    B: [
      "Swipe Files",
      "Training",
      "Case Studies",
      "Support",
      "Physical Products",
      "AI Prompts",
    ],
    C: [
      "Graphics",
      "Resources",
      "Over The Shoulder",
      "Updates",
      "Agreements / Contracts",
      "Spreadsheets",
    ],
  };

  const MODALITY_TIER_MAP = {};
  Object.keys(OFFER_MODALITIES).forEach((tier) => {
    OFFER_MODALITIES[tier].forEach((name) => {
      MODALITY_TIER_MAP[name.toLowerCase()] = { tier, name };
    });
  });

  function calcModalityLeverage(selected) {
    const list = Array.isArray(selected) ? selected : [];
    const counts = { S: 0, A: 0, B: 0, C: 0 };
    const matched = [];
    const seen = new Set();

    list.forEach((raw) => {
      const key = String(raw || "").trim().toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      const info = MODALITY_TIER_MAP[key];
      if (info) {
        counts[info.tier] += 1;
        matched.push(info);
      }
    });

    const total = matched.length;
    if (total === 0) {
      return {
        score: 0,
        tier: "None",
        highestTier: "None",
        counts,
        total: 0,
        label: "No modalities selected",
        advice: "Anchor your offer with at least one S-Tier or A-Tier modality, then layer B/C-Tier bonuses to remove execution friction.",
        estimatedMultiplier: "1.0x",
      };
    }

    const rawPoints = counts.S * 34 + counts.A * 22 + counts.B * 12 + counts.C * 6;
    const balanceBonus = (counts.S > 0 || counts.A > 0) && (counts.B > 0 || counts.C > 0) ? 10 : 0;
    const score = Math.min(100, rawPoints + balanceBonus);
    const highestTier = counts.S > 0 ? "S" : counts.A > 0 ? "A" : counts.B > 0 ? "B" : "C";

    let label = "Entry Value Stack";
    let advice = "Add an A-Tier feedback loop (Community, Critique, Templates) or S-Tier anchor to raise perceived value.";
    let estimatedMultiplier = "1.5x";

    if (score >= 85 && counts.S > 0) {
      label = "S-Tier High-Leverage Stack";
      advice = "Strong execution anchor paired with speed enhancers. Spend 2-3x more pitch time presenting your bonuses than the core offer.";
      estimatedMultiplier = "5x–10x";
    } else if (score >= 65) {
      label = "A-Tier Scalable Leverage";
      advice = "Great perceived value-to-effort ratio. Consider adding 1 S-Tier VIP tier or Done-For-You fast-start bonus.";
      estimatedMultiplier = "3x–5x";
    } else if (score >= 38) {
      label = "B-Tier Enablement Stack";
      advice = "Solid educational proof and templates. Pair with Critique, Group coaching, or Software to lift price elasticity.";
      estimatedMultiplier = "2x–3x";
    }

    return {
      score,
      tier: highestTier,
      highestTier,
      counts,
      total,
      label,
      advice,
      estimatedMultiplier,
    };
  }

  // ------------------------------------------------------------------------
  // Constants: 12 Memory Categories
  // ------------------------------------------------------------------------
  const MEMORY_CATEGORIES = [
    "About You",
    "About Your Business",
    "Your Audience",
    "Brand Voice & Style",
    "Offers",
    "Products & Services",
    "Stories & Anecdotes",
    "Social Proof & Results",
    "Objections & FAQ",
    "Content Strategy",
    "Goals & Priorities",
    "Other",
  ];

  // ------------------------------------------------------------------------
  // Constants: Pre-Seeded Asset Library Playbooks (present on EVERY workspace)
  // ------------------------------------------------------------------------
  const PRESEEDED_ASSETS = [
    {
      id: "asset-offer-modalities",
      title: "Offer Modalities (S/A/B/C) Playbook",
      type: "Playbook",
      origin: "system",
      preseeded: true,
      url: "OutlierLab/reference/offer-modalities-playbook.md",
      createdAt: "Pre-seeded",
      content: `# Offer Modalities (S/A/B/C) Playbook

Higher-tier modalities command exponentially higher perceived value because they collapse time, effort, and execution risk for the buyer.

## S-Tier — Highest Perceived Value (Execution & Direct Access)
- Done For You
- Software
- 1-on-1 coaching
- Reseller License
- Live Event

## A-Tier — High Leverage (Feedback, Speed & Status)
- Community
- Group coaching
- Critique
- Templates
- Certification

## B-Tier — Structured Proof & Enablement
- Swipe Files
- Training
- Case Studies
- Support
- Physical Products
- AI Prompts

## C-Tier — Supporting Enhancers & Stack Builders
- Graphics
- Resources
- Over The Shoulder
- Updates
- Agreements / Contracts
- Spreadsheets

## Offer Stack Design Rules
1. **Anchor High:** Every flagship offer needs at least one S-Tier or A-Tier anchor.
2. **Objection-Mapped Bonuses:** Each B/C-Tier bonus must directly solve the *next* bottleneck created by buying the core offer.
3. **2–3x Bonus Presentation Rule:** Spend 2–3x more time walking through the transformation of your bonuses than describing the core deliverable.`,
    },
    {
      id: "asset-offer-close-sequence",
      title: "High-Converting Offer Close Sequence",
      type: "Playbook",
      origin: "system",
      preseeded: true,
      url: "OutlierLab/reference/high-converting-offer-close-sequence.md",
      createdAt: "Pre-seeded",
      content: `# High-Converting Offer Close Sequence

Use this 8-step architecture when transitioning from teaching/storytelling into your offer across webinars, VSLs, sales calls, and launch emails.

## 1. Permission Pivot & Gap Frame
- Recap the 3 core shifts you just proved.
- Frame the choice: implement alone through trial-and-error, or install the proven system with speed and certainty.

## 2. Core Offer Promise & Mechanism
- State the exact measurable outcome, timeframe, and unique mechanism in one crisp sentence.
- Name the Core Deliverable and assign its anchor real-world value.

## 3. Core Stack Breakdown
- Walk through each core component: **What it is → Why it matters → What painful friction it eliminates**.

## 4. Bonus Amplification (2–3x Time Rule)
- Introduce 3–5 targeted bonuses (Templates, Swipe Files, Audits, Software, Fast-Action 1-on-1).
- Explicitly connect each bonus to a silent buyer objection ("I don't have time", "I'm not technical", "My team won't adopt it").

## 5. Total Value Anchor & "If All This Did" Reframe
- Sum the standalone perceived value cleanly.
- Ask 3 concrete "If all this did was..." questions tied to time saved, revenue gained, or headaches eliminated.

## 6. Price Drop & Justification
- Contrast total value against the real investment.
- Explain clearly *why* the price is accessible (volume, mission, case-study cohort, software leverage).

## 7. Asymmetric Risk Reversal (Guarantee)
- Remove buyer risk with a clear, specific, conditional or unconditional guarantee tied to implementation.

## 8. Urgency, Scarcity & Single Clear CTA
- Give a real reason to act now (cohort cap, fast-action bonus deadline, live kickoff date).
- End with one unmistakable next action (button, keyword comment, or booking link).`,
    },
  ];

  // ------------------------------------------------------------------------
  // Constants: 36 Structured Viral Storytelling Formats
  // ------------------------------------------------------------------------
  const STORYTELLING_FORMATS = [
    {
      id: "contrarian-teardown",
      name: "Contrarian Teardown",
      category: "Contrarian",
      summary: "Challenge an accepted industry best practice, expose why it quietly fails, and show the simpler replacement.",
      example: "Stop building 40-step automations that break by Friday — fix this 1 bottleneck instead.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Call out the popular advice directly and state why it backfires." },
        { part: "BODY", sec: "3-45s", guide: "Show 1 concrete failure example, then demonstrate the 3-step simpler replacement." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to comment a keyword for the clean checklist or framework." },
      ],
      questions: ["What popular advice in your niche actually hurts results?", "What real example proves it?", "What is your simpler 3-step replacement?"],
    },
    {
      id: "before-after-bridge",
      name: "Before / After / Bridge",
      category: "Case Study",
      summary: "Paint a vivid painful before-state, jump to a measurable after-state, and unpack the exact bridge between them.",
      example: "Six months ago they were stuck at $39K/mo working 70 hours. Here is the 1 system that took them past $300K/mo.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Contrast the stark before and after numbers in one punchy sentence." },
        { part: "BODY", sec: "3-45s", guide: "Spend 10s on the real pain, 5s on the result, and 30s on the exact 3-step bridge." },
        { part: "CTA", sec: "45-60s", guide: "Offer the breakdown doc or audit so they can install the same bridge." },
      ],
      questions: ["What was the exact before metric and pain?", "What is the verified after metric?", "What 3 moves created the shift?"],
    },
    {
      id: "two-hour-rescue",
      name: "Crisis / Rescue Story",
      category: "Story",
      summary: "Open in the middle of a high-stakes meltdown, walk through the ticking clock, and share the principle that saved the day.",
      example: "Two hours before an 8-figure launch, their entire workflow collapsed. Here is how we fixed it in 18 minutes.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Drop viewers straight into the moment of highest tension (in media res)." },
        { part: "BODY", sec: "3-45s", guide: "Explain what broke, the diagnosis nobody noticed, and the fast fix." },
        { part: "CTA", sec: "45-60s", guide: "Turn the rescue lesson into a reusable rule and offer the template." },
      ],
      questions: ["What was the high-stakes moment?", "What actually caused the breakdown?", "What takeaway can the viewer apply today?"],
    },
    {
      id: "live-screen-audit",
      name: "Over-the-Shoulder Live Audit",
      category: "Breakdown",
      summary: "Pull up a real page, workflow, ad, or script and critique 3 specific flaws while fixing them live.",
      example: "I audited 50 founder landing pages this week — 47 made the exact same mistake above the fold.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Show the live screen immediately with a visual highlight on mistake #1." },
        { part: "BODY", sec: "3-45s", guide: "Point out 3 concrete issues and show the exact rewritten fix for each." },
        { part: "CTA", sec: "45-60s", guide: "Ask viewers to drop their handle or comment to get audited next." },
      ],
      questions: ["What asset are you auditing live?", "What 3 mistakes stand out immediately?", "What does the upgraded version look like?"],
    },
    {
      id: "3-level-evolution",
      name: "Beginner vs. Pro vs. Top 1%",
      category: "Comparison",
      summary: "Compare how three tiers of operators solve the same problem so viewers immediately self-identify and crave level 3.",
      example: "How beginners, intermediates, and top 1% operators use AI to write weekly content.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Promise a 3-level breakdown of a familiar everyday task." },
        { part: "BODY", sec: "3-45s", guide: "Show Level 1 (messy/manual), Level 2 (overcomplicated), Level 3 (clean leverage)." },
        { part: "CTA", sec: "45-60s", guide: "Ask which level they are at right now and offer the Level 3 SOP." },
      ],
      questions: ["What everyday task are you comparing?", "What does the naive approach look like?", "What makes the Top 1% system effortless?"],
    },
    {
      id: "unpopular-truth",
      name: "Hard Truth Confession",
      category: "Authority",
      summary: "Deliver a blunt, empathetic truth your audience needs to hear from a trusted advisor who refuses to sugarcoat.",
      example: "You don't have a traffic problem — you have an offer clarity problem, and more reels won't fix it.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Open with a calm, direct diagnosis that reframes their real bottleneck." },
        { part: "BODY", sec: "3-45s", guide: "Prove why chasing the symptom wastes months, then give the 2-step diagnostic." },
        { part: "CTA", sec: "45-60s", guide: "Invite them to take the diagnostic or save the post for Monday morning." },
      ],
      questions: ["What comfortable lie is your audience telling themselves?", "What proof makes this undeniable?", "What is the honest first fix?"],
    },
    {
      id: "numbered-playbook",
      name: "Steal My Exact Checklist",
      category: "Tactical",
      summary: "Pack 3 to 5 tight, zero-fluff steps viewers can screenshot and execute immediately.",
      example: "Steal my exact 4-step pre-flight checklist before hitting publish on any short-form video.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Promise a tangible, repeatable checklist with a clear payoff." },
        { part: "BODY", sec: "3-45s", guide: "Deliver steps 1–4 rapidly with on-screen numbers and concrete micro-examples." },
        { part: "CTA", sec: "45-60s", guide: "Prompt viewers to save for later or comment for the Notion template." },
      ],
      questions: ["What repeatable process gets you reliable results?", "What are the 3-5 exact steps?", "What mistake does each step prevent?"],
    },
    {
      id: "costly-mistake-autopsy",
      name: "Expensive Mistake Autopsy",
      category: "Story",
      summary: "Share a painful personal mistake (with real dollar or time cost) so viewers trust your vulnerability and learn fast.",
      example: "I wasted $42,000 and 4 months learning this lesson so you can skip it in 45 seconds.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Lead with the exact dollar/time cost and the promise to save them from it." },
        { part: "BODY", sec: "3-45s", guide: "Explain what you assumed, what actually happened, and the rule you live by now." },
        { part: "CTA", sec: "45-60s", guide: "Ask if they have hit this trap and point them to the safer playbook." },
      ],
      questions: ["What mistake cost you real money or time?", "Why did it seem smart at the time?", "What rule protects you now?"],
    },
    {
      id: "reverse-engineering-winner",
      name: "Reverse-Engineer an Outlier",
      category: "Breakdown",
      summary: "Deconstruct why a specific viral video, campaign, or brand exploded using 3 repeatable psychological levers.",
      example: "This 28-second video got 4.2M views with zero fancy editing. Here are the 3 psychology tricks hidden inside.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Show the outlier result and frame it as a hidden blueprint anyone can copy." },
        { part: "BODY", sec: "3-45s", guide: "Break down 1) Hook pattern, 2) Pacing/retention loop, 3) Conversion payoff." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to follow for daily outlier teardowns." },
      ],
      questions: ["Which outlier are you dissecting?", "What surprised you most about why it worked?", "How can your viewer adapt it this week?"],
    },
    {
      id: "myth-vs-reality",
      name: "Myth vs. Reality Rapid-Fire",
      category: "Contrarian",
      summary: "Knock down 3 persistent industry myths back-to-back with crisp reality checks.",
      example: "3 AI agency myths keeping founders broke in 2026 — especially #2.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Tease 3 myths and flag one specific number to hold retention." },
        { part: "BODY", sec: "3-45s", guide: "Alternate fast: 'Myth: X. Reality: Y.' Keep each pair under 12 seconds." },
        { part: "CTA", sec: "45-60s", guide: "Ask which myth they used to believe in the comments." },
      ],
      questions: ["What 3 myths stall your ideal buyer?", "What is the crisp 1-line reality for each?", "Which one is most surprising?"],
    },
    {
      id: "start-from-zero",
      name: "If I Had to Start Over From $0",
      category: "Tactical",
      summary: "Strip away all complexity by mapping the exact 30-day sequence you would run if you lost everything today.",
      example: "If I lost my audience, team, and revenue tomorrow, here is the exact 30-day plan I'd run to hit $25K/mo.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Pose the clean-slate constraint with a concrete 30-day target." },
        { part: "BODY", sec: "3-45s", guide: "Break into Week 1 (offer), Week 2 (outreach/content), Week 3-4 (delivery/proof)." },
        { part: "CTA", sec: "45-60s", guide: "Offer the 1-page roadmap doc via keyword comment." },
      ],
      questions: ["What exact milestone would you aim for in 30 days?", "What would you ruthlessly ignore?", "What 3 weekly actions matter most?"],
    },
    {
      id: "tool-stack-reveal",
      name: "Minimalist Stack Reveal",
      category: "Listicle",
      summary: "Show the exact 3–5 tools running your real operation — and explicitly name the bloated tools you canceled.",
      example: "I canceled 11 subscriptions last month. These 4 tools now run 90% of my entire business.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Lead with subtraction (what you cut) before showing what survived." },
        { part: "BODY", sec: "3-45s", guide: "List each tool with its single clear job and exact monthly cost/payoff." },
        { part: "CTA", sec: "45-60s", guide: "Offer the full stack links and setup SOP." },
      ],
      questions: ["What bloated tools did you drop?", "Which 3-5 tools actually carry the load?", "What exact job does each one own?"],
    },
    {
      id: "client-conversation-snippet",
      name: "Eavesdrop on a Client Breakthrough",
      category: "Case Study",
      summary: "Retell a real 60-second moment from a client call where one reframing question unlocked everything.",
      example: "A founder on a call yesterday told me 'AI doesn't work for my team.' I asked him 1 question and he went silent.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Quote the real client objection verbatim and tease the 1-question flip." },
        { part: "BODY", sec: "3-45s", guide: "Share the question, their realization, and the exact fix you installed together." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers facing the same objection to try the diagnostic question." },
      ],
      questions: ["What exact words did the client say?", "What question broke the stalemate?", "What changed immediately after?"],
    },
    {
      id: "visual-metaphor-explainer",
      name: "Napkin / Whiteboard Metaphor",
      category: "Breakdown",
      summary: "Simplify an intimidating technical or strategic concept using a dead-simple physical analogy or 3-box drawing.",
      example: "Everyone overcomplicates funnels. Think of your business like a 3-bucket water pipe — let me draw it.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Introduce the everyday metaphor while starting the visual sketch." },
        { part: "BODY", sec: "3-45s", guide: "Map each part of the metaphor to their business bottleneck in plain English." },
        { part: "CTA", sec: "45-60s", guide: "Ask which bucket is leaking in their business right now." },
      ],
      questions: ["What complex idea confuses buyers?", "What everyday physical metaphor makes it instant?", "What is the single takeaway?"],
    },
    {
      id: "data-backed-pattern",
      name: "I Analyzed 100 X — Here's the Data",
      category: "Authority",
      summary: "Earn instant authority by summarizing patterns discovered across a real batch of videos, ads, or calls.",
      example: "I analyzed 100 viral founder reels from the past 30 days. 78% used the exact same 4-word opening structure.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "State the sample size and the single most surprising percentage." },
        { part: "BODY", sec: "3-45s", guide: "Share the top 3 repeatable patterns with concrete examples." },
        { part: "CTA", sec: "45-60s", guide: "Offer the full swipe sheet or research report." },
      ],
      questions: ["What dataset did you review?", "What surprising pattern jumped out?", "How can a viewer apply pattern #1 today?"],
    },
    {
      id: "silent-killer-diagnosis",
      name: "The Hidden Tax / Silent Killer",
      category: "Contrarian",
      summary: "Name an invisible leak draining your audience's revenue or time, give it a memorable label, and show how to plug it.",
      example: "There is a 'First-3-Seconds Tax' quietly burning 70% of your ad budget — here is how to spot it in 10 seconds.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Name the hidden leak with a memorable coin-a-term label." },
        { part: "BODY", sec: "3-45s", guide: "Show how to detect it in their metrics and the quick repair." },
        { part: "CTA", sec: "45-60s", guide: "Prompt them to check their own numbers right after watching." },
      ],
      questions: ["What invisible leak costs your buyer money?", "What memorable name describes it?", "How do they fix it fast?"],
    },
    {
      id: "day-in-the-system",
      name: "Behind the Scenes: How It Actually Runs",
      category: "Story",
      summary: "Pull back the curtain on a real working system, SOP, or daily rhythm instead of abstract theory.",
      example: "People think running 3 businesses takes 14-hour days. Here is the 20-minute morning system that runs my desk.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Contrast the stressful stereotype with your calm behind-the-scenes reality." },
        { part: "BODY", sec: "3-45s", guide: "Walk step-by-step through the actual workflow on screen or in real life." },
        { part: "CTA", sec: "45-60s", guide: "Ask if they want the template or full walkthrough." },
      ],
      questions: ["What real routine or system runs smoothly for you?", "What steps happen in order?", "What stress does it eliminate?"],
    },
    {
      id: "objection-crusher",
      name: "Comment Reply / Skeptic Crusher",
      category: "Authority",
      summary: "Take a skeptical comment or common sales objection and answer it calmly with undeniable logic and proof.",
      example: "'This only works if you already have a huge audience.' Let's test that math in 30 seconds.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Put the exact skeptical quote on screen and validate why people think it." },
        { part: "BODY", sec: "3-45s", guide: "Dismantle the objection with simple math and a small-account counterexample." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to drop their toughest objection for the next episode." },
      ],
      questions: ["What skeptic objection comes up constantly?", "What math or proof refutes it?", "What next step removes their doubt?"],
    },
    {
      id: "micro-framework-acronym",
      name: "Named Micro-Framework",
      category: "Tactical",
      summary: "Package your proprietary method into a sticky 3-to-5-letter acronym or 3-pillar mental model.",
      example: "Every high-converting hook follows the 3-part C.U.R. loop: Context, Tension, Payoff.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Introduce the named framework and the exact result it produces." },
        { part: "BODY", sec: "3-45s", guide: "Unpack each letter/pillar in 10 seconds with a real example." },
        { part: "CTA", sec: "45-60s", guide: "Encourage saving and trying it on their very next draft." },
      ],
      questions: ["What is the name of your framework?", "What are its 3-4 parts?", "What concrete example brings it to life?"],
    },
    {
      id: "speed-challenge",
      name: "60-Second Build Challenge",
      category: "Breakdown",
      summary: "Put a visible timer on screen and build a real deliverable from scratch before the clock hits zero.",
      example: "Can we turn one rough voice memo into a full week of LinkedIn posts and reels in under 60 seconds? Watch.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "State the bold time-boxed challenge and start the visible timer." },
        { part: "BODY", sec: "3-45s", guide: "Fast-cut through the exact inputs, prompts, and real output." },
        { part: "CTA", sec: "45-60s", guide: "Show the finished asset and offer the exact workflow." },
      ],
      questions: ["What impressive output can you build rapidly?", "What are the 3 visible steps?", "What proves the quality at the end?"],
    },
    {
      id: "this-vs-that-script",
      name: "Weak Line vs. Winning Line",
      category: "Comparison",
      summary: "Show a generic version of copy/hook/email side-by-side with an upgraded high-converting rewrite and explain why.",
      example: "Don't say 'Here are 5 tips for better ads.' Say this instead — it doubled our hold rate.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Read the boring version everyone uses and immediately slash it." },
        { part: "BODY", sec: "3-45s", guide: "Show 3 rapid before/after swaps and name the psychological shift in each." },
        { part: "CTA", sec: "45-60s", guide: "Offer the full swipe bank of winning swaps." },
      ],
      questions: ["What weak phrasing do people default to?", "What is your sharp rewrite?", "Why does the rewrite hold attention better?"],
    },
    {
      id: "origin-turning-point",
      name: "Origin Turning Point",
      category: "Story",
      summary: "Tell the specific moment that shifted your identity or philosophy and made you build what you offer today.",
      example: "Three years ago I almost shut down my agency on a Tuesday night. One notebook page changed everything.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Anchor a specific time, place, and emotional low point." },
        { part: "BODY", sec: "3-45s", guide: "Describe the realization, the single decision you made, and how it compounded." },
        { part: "CTA", sec: "45-60s", guide: "Connect your turning point to the viewer's current crossroads." },
      ],
      questions: ["What specific day or moment shifted your path?", "What insight hit you?", "How does that belief guide your work now?"],
    },
    {
      id: "industry-prediction",
      name: "What Changes in the Next 12 Months",
      category: "Authority",
      summary: "Position yourself as a forward-looking leader by calling 3 clear shifts already underway and how to prepare.",
      example: "The agency model that printed money in 2023 is dying quietly. Here is what replaces it over the next 12 months.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Make a bold, grounded prediction tied to observable evidence today." },
        { part: "BODY", sec: "3-45s", guide: "Explain what is dying, what is rising, and 2 moves to get ahead early." },
        { part: "CTA", sec: "45-60s", guide: "Ask viewers if they agree or think it'll play out differently." },
      ],
      questions: ["What shift are you already seeing firsthand?", "Who gets left behind?", "How should smart operators adapt now?"],
    },
    {
      id: "math-breakdown",
      name: "Back-of-the-Napkin Math",
      category: "Breakdown",
      summary: "Demystify a scary revenue or growth target by breaking it down into tiny, achievable daily unit math.",
      example: "$100K/month sounds huge until you look at the actual math: it's just 17 clients at $5,900. Here is how to map it.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Take an intimidating goal and shrink it into disarmingly simple math." },
        { part: "BODY", sec: "3-45s", guide: "Walk through traffic → leads → close rate → LTV in 4 clean numbers." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to plug in their own price point in the comments." },
      ],
      questions: ["What big goal feels overwhelming to your audience?", "What is the exact unit math?", "Which single lever moves the total fastest?"],
    },
    {
      id: "steal-this-prompt",
      name: "Copy-Paste Prompt / SOP Drop",
      category: "Tactical",
      summary: "Give away one genuinely high-craft prompt or template live on screen and show the raw output.",
      example: "Paste this 6-line prompt into Claude before your next sales call — it builds your exact objection map in 15 seconds.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Promise an instant, specific output from a single copy-paste asset." },
        { part: "BODY", sec: "3-45s", guide: "Show the exact prompt structure, why each constraint matters, and the real output." },
        { part: "CTA", sec: "45-60s", guide: "Comment a keyword to receive the copy-paste text." },
      ],
      questions: ["What annoying task does this prompt eliminate?", "What makes this prompt better than a generic one?", "What does the real result look like?"],
    },
    {
      id: "red-flags-checklist",
      name: "3 Red Flags to Spot Immediately",
      category: "Listicle",
      summary: "Protect your audience from bad hires, bad tools, or bad strategies by listing 3 unmistakable warning signs.",
      example: "Before you hire any marketing agency this quarter, check for these 3 red flags on the discovery call.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Frame this as a quick protection filter before a costly decision." },
        { part: "BODY", sec: "3-45s", guide: "Deliver 3 crisp red flags + the exact green flag to demand instead." },
        { part: "CTA", sec: "45-60s", guide: "Suggest saving or sending this to a co-founder." },
      ],
      questions: ["What risky decision is your buyer about to make?", "What 3 warning signs give away a bad option?", "What should they look for instead?"],
    },
    {
      id: "founder-rant-reframe",
      name: "Calm Operator Rant",
      category: "Contrarian",
      summary: "Channel righteous frustration against industry BS, then pivot swiftly into constructive, practical clarity.",
      example: "I'm tired of watching smart founders buy $3,000 prompt packs when their real problem is a broken follow-up habit.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Open with authentic conviction against a specific bad industry practice." },
        { part: "BODY", sec: "3-45s", guide: "Explain who gets hurt, then pivot calmly to the grounded solution." },
        { part: "CTA", sec: "45-60s", guide: "Rally your people: 'If you prefer real systems over hype, follow along.'" },
      ],
      questions: ["What industry nonsense genuinely frustrates you?", "Why does it hurt good people?", "What is your principled alternative?"],
    },
    {
      id: "unfair-advantage",
      name: "The Unfair Advantage Lever",
      category: "Authority",
      summary: "Highlight one overlooked asset your audience already owns (transcripts, reviews, emails) and show how to monetize it.",
      example: "You are sitting on a goldmine of winning video hooks and ignoring it: your last 10 sales call recordings.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Tell viewers they already own the answer and reveal where it is hiding." },
        { part: "BODY", sec: "3-45s", guide: "Show the 3-step extraction process turning raw exhaust into high-ROI assets." },
        { part: "CTA", sec: "45-60s", guide: "Offer the extraction workflow or prompt." },
      ],
      questions: ["What existing asset is your audience underusing?", "How do you turn it into value in under 20 minutes?", "What real output have you gotten from it?"],
    },
    {
      id: "micro-case-study-receipts",
      name: "Receipts-First Mini Case Study",
      category: "Case Study",
      summary: "Open with blurred/verified dashboard receipts, explain the exact constraint, and isolate the 1 change that drove the lift.",
      example: "49 out of 50 refund requests turned into retained customers. Here is the exact 3-step funnel we installed.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Lead with the undeniable metric and show visual proof immediately." },
        { part: "BODY", sec: "3-45s", guide: "State the starting bottleneck, the exact mechanism installed, and why it worked." },
        { part: "CTA", sec: "45-60s", guide: "Offer the blueprint or invite qualified leads to book a diagnostic." },
      ],
      questions: ["What standout client or personal metric can you prove?", "What single mechanism caused the lift?", "Who else can apply it?"],
    },
    {
      id: "stop-doing-list",
      name: "The Stop-Doing Subtraction",
      category: "Listicle",
      summary: "Give overwhelmed viewers relief by naming 3 busywork habits they can delete this week with zero revenue loss.",
      example: "Want 10 hours back this week? Delete these 3 fake-productive habits from your calendar today.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Promise time or clarity back purely through subtraction." },
        { part: "BODY", sec: "3-45s", guide: "Name 3 sacred cows to cut and what single high-leverage action replaces them." },
        { part: "CTA", sec: "45-60s", guide: "Ask which one they are cutting first." },
      ],
      questions: ["What busywork traps your audience?", "Why does cutting it actually improve results?", "What should they do with the saved time?"],
    },
    {
      id: "psychology-trigger",
      name: "Buyer Psychology Trigger",
      category: "Breakdown",
      summary: "Teach one timeless persuasion or retention principle and demonstrate how to apply it in content, ads, or offers.",
      example: "Why 90% of offers feel 'expensive' even at $97 — and the 1 modality shift that makes $2,997 feel like a steal.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Name a puzzling buyer behavior everyone has experienced." },
        { part: "BODY", sec: "3-45s", guide: "Explain the psychological driver clearly and show a live example." },
        { part: "CTA", sec: "45-60s", guide: "Offer the playbook or ask them to test it on their offer page." },
      ],
      questions: ["What buyer behavior seems counterintuitive?", "What psychological principle explains it?", "How do you apply it ethically?"],
    },
    {
      id: "one-sentence-rule",
      name: "The One-Sentence Operating Rule",
      category: "Authority",
      summary: "Anchor an entire piece around one punchy, quotable operating maxim backed by a crisp story.",
      example: "Never automate chaos. If a workflow is broken manually, AI just helps you create mess 10x faster.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Deliver your crisp, memorable maxim straight to camera." },
        { part: "BODY", sec: "3-45s", guide: "Illustrate with 1 real story and 2 diagnostic questions." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to bookmark the rule and audit one workflow today." },
      ],
      questions: ["What 1-sentence principle do you repeat to clients constantly?", "What story proves it?", "How do viewers apply it today?"],
    },
    {
      id: "decision-tree",
      name: "If / Then Decision Matrix",
      category: "Tactical",
      summary: "Eliminate analysis paralysis by giving viewers a simple branching rule based on their current stage.",
      example: "Not sure whether to run paid ads or organic reels first? Use this 15-second revenue rule.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Name the exact fork-in-the-road decision stalling your audience." },
        { part: "BODY", sec: "3-45s", guide: "Give 3 clear branches: 'If you're at A, do X. If B, do Y. If C, do Z.'" },
        { part: "CTA", sec: "45-60s", guide: "Ask which stage they are in so you can tailor next week's deep dive." },
      ],
      questions: ["What either/or decision confuses buyers?", "What objective metric separates the stages?", "What is the exact right move for each stage?"],
    },
    {
      id: "experiment-report",
      name: "30-Day Experiment Report",
      category: "Case Study",
      summary: "Document a real time-boxed experiment you ran, sharing both what flopped and what unexpectedly won.",
      example: "I tested posting 1 raw 45-second teardown every day for 30 days. Here are the honest numbers — good and bad.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "State the experiment rules and promise unfiltered numbers." },
        { part: "BODY", sec: "3-45s", guide: "Share the hypothesis, the 1 flop, the 1 big winner, and the repeatable rule." },
        { part: "CTA", sec: "45-60s", guide: "Ask what experiment they want you to run next." },
      ],
      questions: ["What experiment did you run recently?", "What surprised you in the results?", "What are you keeping vs. dropping?"],
    },
    {
      id: "offer-teardown-stack",
      name: "Offer Stack Makeover",
      category: "Breakdown",
      summary: "Take a bland commodity offer and rebuild it live using S/A/B/C modalities into an irresistible category-of-one.",
      example: "Watch me turn a generic '$1,500/mo coaching package' into a $5,000 no-brainer offer in 45 seconds.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Show the bland starting offer and promise a dramatic upgrade." },
        { part: "BODY", sec: "3-45s", guide: "Upgrade 1) Promise, 2) Core S/A Modality, 3) Objection-killing bonuses + guarantee." },
        { part: "CTA", sec: "45-60s", guide: "Comment your niche to get your offer rebuilt in the next video." },
      ],
      questions: ["What commodity offer needs an upgrade?", "Which S/A modality transforms its perceived value?", "What guarantee removes the friction?"],
    },
    {
      id: "qa-rapid-clinic",
      name: "3-Question Founder Clinic",
      category: "Listicle",
      summary: "Answer 3 real high-intent audience questions rapid-fire in one crisp episode to showcase range and expertise.",
      example: "3 founder questions from my DMs this week — answered in 15 seconds each.",
      structure: [
        { part: "HOOK", sec: "0-3s", guide: "Tease 3 specific questions and hint at the punchiest one last." },
        { part: "BODY", sec: "3-45s", guide: "Flash each question on screen and give a decisive, zero-fluff 12-second answer." },
        { part: "CTA", sec: "45-60s", guide: "Invite viewers to drop their question below for next week's clinic." },
      ],
      questions: ["What 3 questions keep landing in your DMs?", "What is the sharpest 1-sentence answer to each?", "Which question has the biggest punchline?"],
    },
  ];

  // ------------------------------------------------------------------------
  // Default Workspaces (Zero fake follower/view numbers!)
  // ------------------------------------------------------------------------
  const DEFAULT_WORKSPACES = [
    {
      id: "aisimple",
      name: "AI Simple",
      initials: "AS",
      accent: "#ffc71d",
      accentInk: "#18181b",
      tagline: "AI workflows, automation & high-leverage founder systems",
      scopes: ["ai", "ai-dtc", "marketing-sales", "notion-swipes"],
      creatorHandles: [],
      isCustom: false,
      socials: [
        { platform: "instagram", handle: "@aisimple.co", followers: "—", medianViews: "—", connected: false },
        { platform: "youtube", handle: "@aisimple", followers: "—", medianViews: "—", connected: false },
        { platform: "tiktok", handle: "@aisimple.co", followers: "—", medianViews: "—", connected: false },
        { platform: "facebook", handle: "aisimple", followers: "—", medianViews: "—", connected: false },
      ],
    },
    {
      id: "clickable-impact",
      name: "Clickable Impact",
      initials: "CI",
      accent: "#18181b",
      accentInk: "#ffc71d",
      tagline: "DTC performance creative, paid social & ecommerce scale",
      scopes: ["dtc-agencies", "ai-dtc"],
      creatorHandles: [],
      isCustom: false,
      socials: [
        { platform: "instagram", handle: "@clickableimpact", followers: "—", medianViews: "—", connected: false },
        { platform: "youtube", handle: "@clickableimpact", followers: "—", medianViews: "—", connected: false },
        { platform: "tiktok", handle: "@clickableimpact", followers: "—", medianViews: "—", connected: false },
        { platform: "facebook", handle: "clickableimpact", followers: "—", medianViews: "—", connected: false },
      ],
    },
  ];

  // ------------------------------------------------------------------------
  // Utility Helpers
  // ------------------------------------------------------------------------
  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(n) {
    if (n === null || n === undefined || n === "" || n === "—") return "—";
    const num = Number(n);
    if (!Number.isFinite(num)) return String(n);
    if (Math.abs(num) >= 1_000_000) return (num / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
    if (Math.abs(num) >= 1_000) return (num / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
    return Math.round(num).toLocaleString();
  }

  function fmtPct(n, digits) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "0%";
    const d = typeof digits === "number" ? digits : 0;
    return num.toFixed(d) + "%";
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return "0:00";
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function fmtCurrency(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "$0";
    return "$" + Math.round(num).toLocaleString();
  }

  function relDate(ts) {
    if (!ts) return "—";
    let d;
    if (typeof ts === "number") {
      d = new Date(ts > 1e12 ? ts : ts * 1000);
    } else {
      d = new Date(ts);
    }
    if (isNaN(d.getTime())) return String(ts);
    const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return "Just now";
    if (diffSec < 3600) return Math.floor(diffSec / 60) + "m ago";
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + "h ago";
    if (diffSec < 86400 * 30) return Math.floor(diffSec / 86400) + "d ago";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function slugify(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "workspace";
  }

  function initialsOf(name) {
    const parts = String(name || "WS").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || "WS").slice(0, 2).toUpperCase();
  }

  function deepClone(obj) {
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_) {
      return obj;
    }
  }

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function writeLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // storage quota or private mode
    }
  }

  // ------------------------------------------------------------------------
  // Toast, Modal, Copy & Download Utilities
  // ------------------------------------------------------------------------
  function extractMessage(val, fallback) {
    if (val == null) return fallback || "";
    if (typeof val === "string") return val.trim() || fallback || "";
    if (typeof val === "number" || typeof val === "boolean") return String(val);
    if (val instanceof Error) return extractMessage(val.message, fallback || "Unexpected error");
    if (Array.isArray(val)) {
      const joined = val.map((item) => extractMessage(item, "")).filter(Boolean).join(", ");
      return joined || fallback || "";
    }
    if (typeof val === "object") {
      const priorityKeys = ["message", "error", "detail", "summary", "notes", "note", "text", "title", "label", "code"];
      for (const k of priorityKeys) {
        if (val[k] != null && val[k] !== "") {
          const inner = extractMessage(val[k], "");
          if (inner) return inner;
        }
      }
      const pairs = Object.entries(val)
        .filter(([, v]) => v != null && v !== "" && typeof v !== "function")
        .map(([k, v]) => {
          const txt = extractMessage(v, "");
          return txt ? `${k}: ${txt}` : "";
        })
        .filter(Boolean);
      return pairs.join(" · ") || fallback || "";
    }
    return fallback || "";
  }

  function toast(msg, type) {
    const root = document.getElementById("app-toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast toast-" + (type || "info");
    el.textContent = extractMessage(msg, "");
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      el.style.transition = "opacity 0.18s, transform 0.18s";
      setTimeout(() => el.remove(), 200);
    }, 3400);
  }

  let _modalOnClose = null;

  function openModal(opts) {
    const root = document.getElementById("app-modal-root");
    if (!root) return;
    const cfg = opts || {};
    _modalOnClose = typeof cfg.onClose === "function" ? cfg.onClose : null;
    const maxW = cfg.width ? (typeof cfg.width === "number" ? cfg.width + "px" : String(cfg.width)) : "560px";

    root.innerHTML = `
      <div class="modal-backdrop" id="ol-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ol-modal-title">
        <div class="modal-box" style="max-width:${esc(maxW)}">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="ol-modal-title">${esc(cfg.title || "")}</h2>
              ${cfg.subtitle ? `<p class="modal-subtitle">${esc(cfg.subtitle)}</p>` : ""}
            </div>
            <button type="button" class="modal-close" id="ol-modal-close" aria-label="Close modal">&times;</button>
          </div>
          <div class="modal-body" id="ol-modal-body">${cfg.bodyHtml || ""}</div>
          ${cfg.footerHtml ? `<div class="modal-footer" id="ol-modal-footer">${cfg.footerHtml}</div>` : ""}
        </div>
      </div>
    `;

    const backdrop = document.getElementById("ol-modal-backdrop");
    const closeBtn = document.getElementById("ol-modal-close");
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (backdrop) {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal();
      });
    }

    if (typeof cfg.onMount === "function") {
      cfg.onMount(root.querySelector(".modal-box"));
    }
  }

  function closeModal() {
    const root = document.getElementById("app-modal-root");
    if (root) root.innerHTML = "";
    if (_modalOnClose) {
      const fn = _modalOnClose;
      _modalOnClose = null;
      fn();
    }
  }

  async function copyText(text, label) {
    const value = String(text == null ? "" : text);
    try {
      await navigator.clipboard.writeText(value);
      toast((label || "Copied") + " to clipboard", "ok");
      return true;
    } catch (_) {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        toast((label || "Copied") + " to clipboard", "ok");
        return true;
      } catch (err) {
        toast("Could not copy to clipboard: " + (err && err.message ? err.message : "blocked"), "error");
        return false;
      }
    }
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "export.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ------------------------------------------------------------------------
  // Clean Fetch Wrapper with Transparent 202 Async AI Job Polling
  // ------------------------------------------------------------------------
  function formatGatewayError(status, data, path) {
    if (status === 504) {
      return "The request timed out before finishing. If your Local CLI Bridge is connected, check its Menu Bar icon or try again — long AI runs automatically continue in background polling.";
    }
    const rawStr = data && typeof data.raw === "string" ? data.raw.trim() : "";
    const looksLikeHtml = /^<!doctype\s+html|^<html\b|^<head\b/i.test(rawStr);
    if (status === 503 || status === 502) {
      if (!data || looksLikeHtml || (!data.message && !data.error)) {
        return `The server is temporarily busy or restarting (HTTP ${status}). Please try again in a few seconds.`;
      }
    }
    const candidate = data && (data.message != null ? data.message : data.error);
    if (candidate != null && !looksLikeHtml) {
      const msg = extractMessage(candidate, "HTTP " + status + " from " + path);
      if (/Firestore\s+\w+\s+.*failed\s*\(429\)|RESOURCE_EXHAUSTED|Quota limit exceeded/i.test(msg)) {
        return "Cloud storage daily quota is temporarily throttled. Wait briefly, check Settings → AI Engine & Bridge, or use a connected Local Bridge / server API key.";
      }
      return msg;
    }
    return "HTTP " + status + " from " + path;
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isBridgeRequiredError(errOrPayload) {
    if (!errOrPayload) return false;
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.isBridgeError === "function") {
      return window.OLBridgeConnectModal.isBridgeError(errOrPayload);
    }
    const meta = (errOrPayload.data && typeof errOrPayload.data === "object")
      ? errOrPayload.data
      : ((errOrPayload.payload && typeof errOrPayload.payload === "object")
          ? errOrPayload.payload
          : (typeof errOrPayload === "object" && !(errOrPayload instanceof Error) ? errOrPayload : null));
    const code = String((meta && meta.code) || errOrPayload.code || "").trim().toLowerCase();
    if ((meta && meta.bridgeRequired === false) || errOrPayload.bridgeRequired === false) return false;
    if (code === "quota_throttled" || Boolean(meta && meta.degradedQuota)) return false;
    if (Boolean(meta && meta.bridgeRequired === true) || errOrPayload.bridgeRequired === true) return true;
    if (code === "bridge_required" || code === "no_ai_provider" || code === "aside_required" || code === "bridge_offline") {
      return true;
    }
    const msg = extractMessage(errOrPayload, extractMessage(meta && (meta.message || meta.error), ""));
    if (!msg) return false;
    if (/Firestore\s+\w+\s+.*failed\s*\(429\)|RESOURCE_EXHAUSTED|Quota limit exceeded/i.test(msg)) return false;
    return (
      /Connect your (?:24\/7 |Local Subscription |Local CLI )?Bridge/i.test(msg) ||
      /No\s+(?:["']?[a-z0-9_ -]{1,20}["']?\s+)?AI provider/i.test(msg) ||
      /Aside Browser/i.test(msg) ||
      /pair your (?:24\/7 )?(?:local )?bridge/i.test(msg) ||
      /no (?:online |connected )?(?:24\/7 )?(?:local )?bridge/i.test(msg) ||
      /bridge (?:is )?offline/i.test(msg) ||
      /configure (?:your |an? )?(?:local )?(?:cli )?(?:bridge|ai provider)/i.test(msg) ||
      /no ai engine/i.test(msg)
    );
  }

  function openBridgeConnectModal(opts) {
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.open === "function") {
      return window.OLBridgeConnectModal.open(opts || {});
    }
    return null;
  }

  function maybeOpenBridgeConnectModal(err, opts) {
    if (!isBridgeRequiredError(err)) return false;
    if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.maybeOpenFromError === "function") {
      return window.OLBridgeConnectModal.maybeOpenFromError(err, opts || {});
    }
    return false;
  }

  function shouldAutoTriggerBridgeModal(path, options) {
    if (options && options.suppressBridgeModal === true) return false;
    const p = String(path || "");
    if (/^\/api\/(ai\/status|ai\/config|bridge\/devices|bridge\/pair|health)\b/i.test(p)) return false;
    return true;
  }

  async function pollAsyncAiJob(initialData, sourcePath, opts) {
    const options = opts || {};
    const jobId = String((initialData && initialData.jobId) || "").trim();
    if (!jobId) return initialData;
    const pollUrl = (initialData && initialData.pollUrl) || ("/api/ai/jobs/" + encodeURIComponent(jobId));
    const pollIntervalMs = Math.max(500, Number(options.pollIntervalMs || 2200));
    const maxPollMs = Math.max(15000, Number(options.maxPollMs || 240000));
    const initialElapsed = Math.max(0, Number((initialData && initialData.elapsedMs) || 0));
    const startedAt = Date.now() - initialElapsed;
    const deadline = Date.now() + maxPollMs;
    let transientErrors = 0;

    emit("ai:job-progress", {
      jobId,
      path: sourcePath || "",
      status: (initialData && initialData.status) || "running",
      provider: (initialData && initialData.provider) || "",
      deviceName: (initialData && initialData.deviceName) || "",
      elapsedMs: initialElapsed,
      message: (initialData && initialData.message) || "Running AI job in background…",
    });

    while (Date.now() < deadline) {
      const backoffMs = transientErrors > 0 ? Math.min(8000, pollIntervalMs * (transientErrors + 1)) : pollIntervalMs;
      await sleepMs(backoffMs);
      let res;
      try {
        res = await fetch(pollUrl, { method: "GET", headers: { Accept: "application/json" } });
      } catch (netErr) {
        transientErrors += 1;
        if (transientErrors > 6) {
          throw new Error("Lost connection while polling background AI job — please try again.");
        }
        continue;
      }

      const text = await res.text();
      let poll = {};
      if (text) {
        try {
          poll = JSON.parse(text);
        } catch (_) {
          poll = { raw: text };
        }
      }

      if (!res.ok) {
        if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && transientErrors < 6) {
          transientErrors += 1;
          continue;
        }
        const err = new Error(formatGatewayError(res.status, poll, pollUrl));
        err.status = res.status;
        err.code = poll && poll.code;
        err.data = poll;
        if (shouldAutoTriggerBridgeModal(sourcePath, options)) {
          maybeOpenBridgeConnectModal(err, options.bridgeModalOptions || {});
        }
        throw err;
      }

      transientErrors = 0;
      const elapsedMs = Math.max(Number(poll.elapsedMs || 0), Date.now() - startedAt);
      const status = String(poll.status || (poll.pending ? "running" : (poll.ok === false ? "failed" : "completed")));

      if (poll.pending === true || status === "running" || status === "queued") {
        emit("ai:job-progress", {
          jobId,
          path: sourcePath || "",
          status,
          provider: poll.provider || (initialData && initialData.provider) || "",
          deviceName: poll.deviceName || (initialData && initialData.deviceName) || "",
          elapsedMs,
          message: poll.message || (initialData && initialData.message) || "Running AI job…",
        });
        continue;
      }

      if (status === "failed" || poll.ok === false) {
        const failMsg = extractMessage(poll.message != null ? poll.message : poll.error, "AI job failed");
        emit("ai:job-progress", {
          jobId,
          path: sourcePath || "",
          status: "failed",
          provider: poll.provider || (initialData && initialData.provider) || "",
          deviceName: poll.deviceName || (initialData && initialData.deviceName) || "",
          elapsedMs,
          message: failMsg,
        });
        const err = new Error(failMsg);
        err.status = res.status;
        err.code = poll && poll.code;
        err.data = poll;
        if (shouldAutoTriggerBridgeModal(sourcePath, options)) {
          maybeOpenBridgeConnectModal(err, options.bridgeModalOptions || {});
        }
        throw err;
      }

      emit("ai:job-progress", {
        jobId,
        path: sourcePath || "",
        status: "completed",
        provider: poll.provider || (initialData && initialData.provider) || "",
        deviceName: poll.deviceName || (initialData && initialData.deviceName) || "",
        elapsedMs,
        message: "Completed",
      });

      if (poll.result && typeof poll.result === "object") {
        return poll.result;
      }
      return poll;
    }

    throw new Error("The background AI job took longer than 4 minutes without completing. Check your Local CLI Bridge Menu Bar icon or try again.");
  }

  async function api(path, payload, opts) {
    const options = opts || {};
    const method = options.method || (payload !== undefined ? "POST" : "GET");
    const fetchOpts = {
      method,
      headers: { Accept: "application/json" },
    };

    if (payload !== undefined && method !== "GET") {
      fetchOpts.headers["Content-Type"] = "application/json";
      fetchOpts.body = JSON.stringify(payload);
    }

    let controller = null;
    let timer = null;
    if (options.timeout) {
      controller = new AbortController();
      fetchOpts.signal = controller.signal;
      timer = setTimeout(() => controller.abort(), options.timeout);
    }

    let res;
    try {
      res = await fetch(path, fetchOpts);
    } catch (err) {
      if (timer) clearTimeout(timer);
      const msg = err && err.name === "AbortError"
        ? "Request timed out (" + path + ")"
        : "Network error reaching " + path + " — check your internet connection or Studio server.";
      throw new Error(msg);
    }
    if (timer) clearTimeout(timer);

    const text = await res.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = { raw: text };
      }
    }

    if (!res.ok) {
      const isRemoteStatic = !/^(127\.0\.0\.1|localhost|\[::1\])$/i.test(location.hostname || "");
      let serverMsg = formatGatewayError(res.status, data, path);
      if (isRemoteStatic && res.status === 413 && String(path || "").startsWith("/api/")) {
        serverMsg = "Upload exceeded direct request limit (413) — connect ZeroDrive in Settings → Storage for unlimited multipart video uploads.";
      } else if (isRemoteStatic && (res.status === 404 || res.status === 405) && String(path || "").startsWith("/api/")) {
        serverMsg = extractMessage(data && (data.message != null ? data.message : data.error), `Cloud API route ${path} returned HTTP ${res.status}.`);
      }
      const err = new Error(serverMsg);
      err.status = res.status;
      err.code = data && data.code;
      err.data = data;
      if (shouldAutoTriggerBridgeModal(path, options)) {
        maybeOpenBridgeConnectModal(err, options.bridgeModalOptions || {});
      }
      throw err;
    }

    if (data && data.ok === false && (data.message || data.error)) {
      const err = new Error(extractMessage(data.message != null ? data.message : data.error, "Request failed"));
      err.status = res.status;
      err.code = data.code;
      err.data = data;
      if (shouldAutoTriggerBridgeModal(path, options)) {
        maybeOpenBridgeConnectModal(err, options.bridgeModalOptions || {});
      }
      throw err;
    }

    if ((res.status === 202 || (data && data.pending === true)) && data && data.jobId && options.noPoll !== true) {
      return pollAsyncAiJob(data, path, options);
    }

    return data;
  }

  // ------------------------------------------------------------------------
  // Tiny Event Bus
  // ------------------------------------------------------------------------
  const _listeners = {};
  function on(event, fn) {
    if (!_listeners[event]) _listeners[event] = [];
    _listeners[event].push(fn);
    return () => {
      _listeners[event] = (_listeners[event] || []).filter((f) => f !== fn);
    };
  }
  function emit(event, detail) {
    (_listeners[event] || []).slice().forEach((fn) => {
      try {
        fn(detail);
      } catch (err) {
        console.error("[OL] listener error for", event, err);
      }
    });
  }

  // ------------------------------------------------------------------------
  // Data Hydration
  // ------------------------------------------------------------------------
  const rawData = (typeof window.__DATA__ === "object" && window.__DATA__) ? window.__DATA__ : {};
  const rawConfig = (typeof window.__CONFIG__ === "object" && window.__CONFIG__) ? window.__CONFIG__ : {};
  const rawMeta = (typeof window.__META__ === "object" && window.__META__) ? window.__META__ : {};

  const isLocalHost =
    location.hostname === "127.0.0.1" ||
    location.hostname === "localhost" ||
    location.hostname === "::1";

  window.__LIVE_STUDIO__ = Boolean(isLocalHost);

  const hydratedCreators = Array.isArray(rawData.creators) ? rawData.creators.slice() : [];
  const hydratedReels = Array.isArray(rawData.reels)
    ? rawData.reels.slice()
    : (Array.isArray(rawData.rows) ? rawData.rows.slice() : []);
  const hydratedOwnSocials = Array.isArray(rawData.ownSocials) ? rawData.ownSocials.slice() : [];
  const hydratedScopes = Array.isArray(rawData.scopes) ? rawData.scopes.slice() : [];
  const hydratedCollections = Array.isArray(rawData.collections) ? rawData.collections.slice() : [];
  const hydratedResearch = (rawData.research && typeof rawData.research === "object") ? rawData.research : { candidates: [] };
  const hydratedSingleVideos = [
    ...(Array.isArray(rawConfig.singleVideos) ? rawConfig.singleVideos : []),
    ...(Array.isArray(readLS(LS_SINGLE_VIDEOS, [])) ? readLS(LS_SINGLE_VIDEOS, []) : []),
  ];

  // Deduplicate singleVideos by shortCode/url
  const _svSeen = new Set();
  const runtimeSingleVideos = [];
  hydratedSingleVideos.forEach((v) => {
    if (!v) return;
    const key = (v.shortCode || v.id || v.url || "") + "::" + (v.workspace || v.workspaceId || "aisimple");
    if (!key || _svSeen.has(key)) return;
    _svSeen.add(key);
    runtimeSingleVideos.push(v);
  });

  // ------------------------------------------------------------------------
  // Strict Multi-Workspace Management
  // ------------------------------------------------------------------------
  function sanitizeWorkspace(ws) {
    const id = slugify(ws.id || ws.name || "workspace");
    const isDefault = id === "aisimple" || id === "clickable-impact";
    const socials = Array.isArray(ws.socials) && ws.socials.length
      ? ws.socials.map((s) => ({
          platform: String(s.platform || "instagram").toLowerCase(),
          handle: s.handle || "",
          followers: s.followers || "—",
          medianViews: s.medianViews || "—",
          connected: Boolean(s.connected),
        }))
      : [
          { platform: "instagram", handle: "", followers: "—", medianViews: "—", connected: false },
          { platform: "youtube", handle: "", followers: "—", medianViews: "—", connected: false },
          { platform: "tiktok", handle: "", followers: "—", medianViews: "—", connected: false },
          { platform: "facebook", handle: "", followers: "—", medianViews: "—", connected: false },
        ];

    const isCustom = typeof ws.isCustom === "boolean" ? ws.isCustom : !isDefault;
    const scopes = Array.isArray(ws.scopes) ? ws.scopes.slice() : [];
    const creatorHandles = Array.isArray(ws.creatorHandles)
      ? ws.creatorHandles.map((h) => String(h).replace(/^@/, "").toLowerCase()).filter(Boolean)
      : [];

    return {
      id,
      name: String(ws.name || id).trim(),
      initials: (ws.initials || initialsOf(ws.name || id)).slice(0, 2).toUpperCase(),
      accent: ws.accent || (isDefault && id === "clickable-impact" ? "#18181b" : "#ffc71d"),
      accentInk: ws.accentInk || (ws.accent === "#18181b" || ws.accent === "#1f1f1f" ? "#ffc71d" : "#18181b"),
      tagline: String(ws.tagline || "").trim(),
      scopes,
      creatorHandles,
      isCustom,
      socials,
    };
  }

  function initWorkspaces() {
    const fromConfig = Array.isArray(rawConfig.workspaces) && rawConfig.workspaces.length
      ? rawConfig.workspaces
      : DEFAULT_WORKSPACES;
    const fromLS = readLS(LS_WORKSPACES, null);
    const source = Array.isArray(fromLS) && fromLS.length ? fromLS : fromConfig;

    const map = new Map();
    source.forEach((ws) => {
      if (!ws || (!ws.id && !ws.name)) return;
      const clean = sanitizeWorkspace(ws);
      map.set(clean.id, clean);
    });

    // If config has workspaces not yet in localStorage (e.g., fresh build), include them safely
    if (Array.isArray(fromConfig) && fromLS === null) {
      fromConfig.forEach((ws) => {
        const clean = sanitizeWorkspace(ws);
        if (!map.has(clean.id)) map.set(clean.id, clean);
      });
    }

    if (map.size === 0) {
      DEFAULT_WORKSPACES.forEach((ws) => map.set(ws.id, sanitizeWorkspace(ws)));
    }
    return Array.from(map.values());
  }

  let _workspaces = initWorkspaces();
  let _activeWsId = readLS(LS_ACTIVE_WS, null);
  if (!_activeWsId || !_workspaces.some((w) => w.id === _activeWsId)) {
    _activeWsId = _workspaces[0].id;
  }

  function persistWorkspaces() {
    writeLS(LS_WORKSPACES, _workspaces);
    if (window.__LIVE_STUDIO__) {
      api("/api/workspaces", { workspaces: _workspaces }).catch((err) => {
        console.warn("[OL] workspace server sync failed:", err.message);
      });
    }
  }

  function activeWorkspace() {
    return _workspaces.find((w) => w.id === _activeWsId) || _workspaces[0];
  }

  function switchWorkspace(id) {
    const target = _workspaces.find((w) => w.id === id);
    if (!target) return null;
    _activeWsId = target.id;
    writeLS(LS_ACTIVE_WS, _activeWsId);
    closeWorkspaceMenu();
    loadBrain(target.id);
    if (window.OL_FIREBASE && typeof window.OL_FIREBASE.setActiveWorkspace === "function") {
      try { window.OL_FIREBASE.setActiveWorkspace(target.id); } catch (_) {}
    }
    refreshSidebar();
    emit("workspace:change", target);
    renderCurrentRoute();
    toast("Switched to " + target.name, "info");
    return target;
  }

  function createWorkspace(opts) {
    const cfg = opts || {};
    const name = String(cfg.name || "").trim();
    if (!name) throw new Error("Workspace name is required.");

    let baseId = slugify(cfg.id || name);
    let uniqueId = baseId;
    let suffix = 2;
    while (_workspaces.some((w) => w.id === uniqueId)) {
      uniqueId = baseId + "-" + suffix++;
    }

    // Strict isolation: custom workspaces start 100% empty (scopes: [], creatorHandles: [])
    const ws = sanitizeWorkspace({
      id: uniqueId,
      name,
      initials: cfg.initials || initialsOf(name),
      accent: cfg.accent || "#ffc71d",
      accentInk: cfg.accentInk || (cfg.accent === "#18181b" ? "#ffc71d" : "#18181b"),
      tagline: cfg.tagline || "",
      scopes: Array.isArray(cfg.scopes) ? cfg.scopes : [],
      creatorHandles: Array.isArray(cfg.creatorHandles) ? cfg.creatorHandles : [],
      isCustom: true,
      socials: [
        { platform: "instagram", handle: cfg.instagram || "", followers: "—", medianViews: "—", connected: false },
        { platform: "youtube", handle: cfg.youtube || "", followers: "—", medianViews: "—", connected: false },
        { platform: "tiktok", handle: cfg.tiktok || "", followers: "—", medianViews: "—", connected: false },
        { platform: "facebook", handle: cfg.facebook || "", followers: "—", medianViews: "—", connected: false },
      ],
    });

    _workspaces.push(ws);
    persistWorkspaces();

    // Seed clean empty brain with the 2 pre-seeded Asset Library playbooks
    const freshBrain = buildDefaultBrain(ws);
    _brainCache[ws.id] = freshBrain;
    writeLS(LS_BRAIN_PREFIX + ws.id, freshBrain);
    if (window.__LIVE_STUDIO__) {
      api("/api/brain", { workspaceId: ws.id, brain: freshBrain, syncZeroDrive: true }).catch(() => {});
    }

    _activeWsId = ws.id;
    writeLS(LS_ACTIVE_WS, _activeWsId);
    refreshSidebar();
    emit("workspace:change", ws);
    renderCurrentRoute();
    toast('Created workspace "' + ws.name + '"', "ok");
    return ws;
  }

  function updateWorkspace(id, patch) {
    const idx = _workspaces.findIndex((w) => w.id === id);
    if (idx < 0) return null;
    _workspaces[idx] = sanitizeWorkspace({ ..._workspaces[idx], ...(patch || {}), id: _workspaces[idx].id });
    persistWorkspaces();
    refreshSidebar();
    emit("workspace:update", _workspaces[idx]);
    return _workspaces[idx];
  }

  function deleteWorkspace(id) {
    if (_workspaces.length <= 1) {
      toast("You must keep at least one workspace.", "warn");
      return false;
    }
    const idx = _workspaces.findIndex((w) => w.id === id);
    if (idx < 0) return false;
    const removed = _workspaces.splice(idx, 1)[0];
    delete _brainCache[removed.id];
    try { localStorage.removeItem(LS_BRAIN_PREFIX + removed.id); } catch (_) {}
    persistWorkspaces();

    if (_activeWsId === removed.id) {
      _activeWsId = _workspaces[0].id;
      writeLS(LS_ACTIVE_WS, _activeWsId);
      loadBrain(_activeWsId);
      emit("workspace:change", activeWorkspace());
    }
    refreshSidebar();
    renderCurrentRoute();
    toast('Deleted workspace "' + removed.name + '"', "info");
    return true;
  }

  // Strict Workspace-Isolated Data Selectors (NEVER falls back to all creators/videos!)
  function getWorkspaceCreators(wsOverride) {
    const ws = wsOverride || activeWorkspace();
    if (!ws) return [];
    const wsScopes = new Set((ws.scopes || []).map((s) => String(s).toLowerCase()));
    const wsHandles = new Set((ws.creatorHandles || []).map((h) => String(h).replace(/^@/, "").toLowerCase()));

    if (wsScopes.size === 0 && wsHandles.size === 0) {
      return hydratedCreators.filter((c) => c.workspaceId === ws.id);
    }

    return hydratedCreators.filter((c) => {
      if (c.workspaceId === ws.id) return true;
      const handle = String(c.handle || c.username || "").replace(/^@/, "").toLowerCase();
      if (wsHandles.has(handle)) return true;
      if (!ws.isCustom && wsScopes.size > 0) {
        const cScopes = Array.isArray(c.scopes) ? c.scopes : [];
        return cScopes.some((s) => wsScopes.has(String(s).toLowerCase()));
      }
      return false;
    });
  }

  function normalizeSingleVideoRow(v) {
    const plays = Number(v.plays) || 0;
    const likes = Number(v.likes) || 0;
    const comments = Number(v.comments) || 0;
    const ratio = Number(v.ratio) || 1;
    return {
      shortCode: v.shortCode || v.id || uid("vid"),
      url: v.url || "",
      platform: v.platform || "instagram",
      thumb: v.thumb || null,
      thumbUrl: v.thumbUrl || "",
      hook: v.hook || v.title || (v.caption || "").slice(0, 110) || "Saved Video",
      title: v.title || "",
      transcript: v.transcript || "",
      transcription: v.transcription || {},
      caption: v.caption || v.title || "",
      plays,
      likes,
      comments,
      engagements: likes + comments,
      duration: Number(v.duration) || 0,
      posted_human: v.posted_human || relDate(v.createdAt),
      posted_ts: v.posted_ts || (v.createdAt ? Math.floor(new Date(v.createdAt).getTime() / 1000) : Math.floor(Date.now() / 1000)),
      vph: Number(v.vph) || 0,
      ratio,
      band_class: v.band_class || (ratio >= 5 ? "mega" : ratio >= 2 ? "outlier" : "steady"),
      band_label: v.band_label || (ratio >= 5 ? "Mega Outlier" : ratio >= 2 ? "Outlier" : "Saved URL"),
      creator_handle: (v.creator_handle || v.creator_username || v.tag || "saved").replace(/^@/, ""),
      creator_username: (v.creator_username || v.tag || "saved").replace(/^@/, ""),
      creator_avatar: v.creator_avatar || null,
      creator_verified: Boolean(v.creator_verified),
      breakdown: v.breakdown || null,
      workspaceId: v.workspace || v.workspaceId || "aisimple",
      isSingleVideo: true,
    };
  }

  function getWorkspaceRows(wsOverride) {
    const ws = wsOverride || activeWorkspace();
    if (!ws) return [];

    const wsCreators = getWorkspaceCreators(ws);
    const creatorHandleSet = new Set(
      wsCreators.map((c) => String(c.handle || c.username || "").replace(/^@/, "").toLowerCase())
    );
    (ws.creatorHandles || []).forEach((h) => creatorHandleSet.add(String(h).replace(/^@/, "").toLowerCase()));

    const out = [];
    const seen = new Set();

    // 1. Workspace single videos added directly to THIS workspace
    runtimeSingleVideos.forEach((v) => {
      const targetWs = v.workspace || v.workspaceId || "aisimple";
      if (targetWs !== ws.id) return;
      const row = normalizeSingleVideoRow(v);
      if (!seen.has(row.shortCode)) {
        seen.add(row.shortCode);
        out.push(row);
      }
    });

    // 2. Tracked creator reels matching ONLY this workspace's creators
    if (creatorHandleSet.size > 0) {
      hydratedReels.forEach((r) => {
        const h = String(r.creator_handle || r.creator_username || "").replace(/^@/, "").toLowerCase();
        if (!creatorHandleSet.has(h)) return;
        if (!seen.has(r.shortCode)) {
          seen.add(r.shortCode);
          out.push(r);
        }
      });
    }

    out.sort((a, b) => (Number(b.ratio) || 0) - (Number(a.ratio) || 0) || (Number(b.posted_ts) || 0) - (Number(a.posted_ts) || 0));
    return out;
  }

  function getWorkspaceOwnSocials(wsOverride) {
    const ws = wsOverride || activeWorkspace();
    if (!ws) return [];
    return hydratedOwnSocials.filter((s) => (s.workspaceId || "aisimple") === ws.id);
  }

  function addSingleVideo(entry) {
    if (!entry) return null;
    const ws = activeWorkspace();
    const record = { ...entry, workspace: entry.workspace || entry.workspaceId || ws.id };
    const idx = runtimeSingleVideos.findIndex(
      (v) => (v.shortCode && v.shortCode === record.shortCode) || (v.url && v.url === record.url && (v.workspace || "aisimple") === record.workspace)
    );
    if (idx >= 0) runtimeSingleVideos[idx] = record;
    else runtimeSingleVideos.unshift(record);
    writeLS(LS_SINGLE_VIDEOS, runtimeSingleVideos.slice(0, 120));
    refreshSidebar();
    emit("videos:change", record);
    return normalizeSingleVideoRow(record);
  }

  function addWorkspaceCreator(creatorOrHandle) {
    const ws = activeWorkspace();
    if (!ws) return;
    const handle = (typeof creatorOrHandle === "string"
      ? creatorOrHandle
      : (creatorOrHandle && (creatorOrHandle.handle || creatorOrHandle.username)) || ""
    ).replace(/^@/, "").toLowerCase();
    if (!handle) return;

    if (typeof creatorOrHandle === "object" && creatorOrHandle && !hydratedCreators.some((c) => (c.handle || "").toLowerCase() === handle)) {
      hydratedCreators.push({
        handle,
        username: creatorOrHandle.username || handle,
        name: creatorOrHandle.name || handle,
        followers: creatorOrHandle.followers || 0,
        median_plays: creatorOrHandle.median_plays || 0,
        reels_in_window: creatorOrHandle.reels_in_window || 0,
        verified: Boolean(creatorOrHandle.verified),
        profile_pic: creatorOrHandle.profile_pic || "",
        trackingEnabled: true,
        scopes: creatorOrHandle.scopes || [],
        workspaceId: ws.id,
      });
    }

    if (!ws.creatorHandles.includes(handle)) {
      updateWorkspace(ws.id, { creatorHandles: [...ws.creatorHandles, handle] });
    }
  }

  // ------------------------------------------------------------------------
  // Per-Workspace Brain Store
  // ------------------------------------------------------------------------
  const _brainCache = {};
  let _brainSaveTimer = null;

  function ensurePreseededAssets(assets) {
    const list = Array.isArray(assets) ? assets.slice() : [];
    PRESEEDED_ASSETS.forEach((seed) => {
      if (!list.some((a) => a && a.id === seed.id)) {
        list.unshift(deepClone(seed));
      }
    });
    return list;
  }

  function buildAiSimpleSeedBrain(ws) {
    const primaryPersona = {
      id: "persona_andrew",
      name: "Andrew Naegele",
      role: "Founder & Systems Architect",
      archetype: "The Stern but Loving Parent",
      superheroIdentity: "The Systems Architect",
      mightyTheme: "Build a better business and get your life back by fixing the real bottleneck before adding another AI tool.",
      standFor: "Simplicity over complexity, diagnosing before prescribing, real workflows over prompt hype, measurable ROI.",
      standAgainst: "Shiny prompt-pack hype, tool-hoarding without a process, bloated agencies, complexity theater.",
      sevenElements: {
        origin: "Spent years inside high-velocity marketing, funnels, and agency ops watching smart founders burn out on messy processes before codifying the SIMPLE Method.",
        parables: "The 2-Hour Launch Rescue (fixing an 8-figure founder's broken prompt stack right before launch); The $100K Bottleneck Trap.",
        miracles: "Helped scale LeadGenJay $39K -> $300K+/mo; 49 of 50 customers retained via Refund Save Funnel; built autonomous local Mac agent fleets.",
        insiderLanguage: "The SIMPLE Method, HINGES, Leveraged Exhaust, Diagnosis Before Prescription, Bottleneck-First AI, Reps Shipped",
        dogma: "1) Never automate chaos. 2) Diagnose before you prescribe. 3) Simplify, don't explain. 4) One real workflow beats 50 shiny tools.",
        enemies: "Shiny-object AI hype, prompt-pack sellers, bloated SaaS stacks, complexity theater",
        flaws: "ADHD operator who used to chase every new tool and overbuild before learning restraint and simple systems win.",
      },
      jamesBondTest: [
        "Founder of AI Simple & creator of the SIMPLE Method",
        "ADHD systems builder who turns messy founder exhaust into calm leverage",
        "Diagnoses the single bottleneck before touching an AI tool",
        "Fixes broken prompts & workflows live (2-hour launch rescues)",
        "Writes HINGES on Substack — small changes, useful leverage",
        "Anti-hype operator who simplifies instead of over-explaining",
        "Runs local-first AI agents & Life OS across multiple businesses",
      ],
      writingStyle: "Direct, punchy, short sentences (<11 words average). Concrete numbers and real named tools. Open with a sharp pattern interrupt or contrarian diagnosis, simplify one mechanism cleanly, zero corporate buzzwords.",
      voices: [
        {
          id: "v1",
          name: "AI Simple Video Voice",
          type: "Video",
          notes: "Direct, punchy, short sentences (<11 words average). Concrete numbers and real named tools. Open with a sharp diagnosis, zero fluff.",
          sample: "Stop building 47-node automations that break by Friday. Fix the 1 workflow draining 8 hours every week first.",
        },
        {
          id: "v2",
          name: "AI Simple Story Email Voice",
          type: "Email",
          notes: "Conversational 1-to-1 story opening, sharp bridge to core lesson, clean single CTA in the PS.",
          sample: "Two hours before a major launch, an 8-figure founder's prompt chain collapsed...",
        },
      ],
      stories: [
        {
          id: "st1",
          title: "The 2-Hour Launch Rescue",
          falseBelief: "More AI tools equals more output",
          body: "Two hours before a major launch, an 8-figure founder's 20-step prompt chain broke. We stripped it down to 3 calm steps and saved the entire launch.",
          createdAt: "2026-11-26",
        },
      ],
      accountHooks: [
        { id: "ah1", text: "Stop building 47-node AI automations that break by Friday — fix this 1 bottleneck first.", angle: "Contrarian", storyTitle: "The 2-Hour Launch Rescue" },
        { id: "ah2", text: "Two hours before an 8-figure launch, their entire AI stack collapsed. Here is the 3-step fix we installed.", angle: "Origin", storyTitle: "The 2-Hour Launch Rescue" },
        { id: "ah3", text: "If an AI workflow takes longer to maintain than to run, kill it today.", angle: "Dogma", storyTitle: "Core Rule" },
      ],
      coachBot: {
        bio: "Founder Persona Coach for AI Simple. Diagnoses bottlenecks, extracts stories, and architects high-converting offers.",
        rules: "Diagnose before prescribing. Be direct, practical, and specific. Keep answers actionable.",
        starters: "Where is our highest-leverage bottleneck right now?\nInterview me to extract a story + 5 account hooks.\nAudit my offer stack using S/A/B/C modalities.",
        ctaLabel: "Comment 'SIMPLE' or take the free AI Bottleneck Assessment at aisimple.co",
        ctaUrl: "https://aisimple.co",
      },
    };

    return {
      workspace: { id: ws.id, name: ws.name, tagline: ws.tagline || "" },
      personas: [primaryPersona],
      persona: primaryPersona,
      avatars: [
        {
          id: "av1",
          name: "Overwhelmed 7-Figure Founder",
          occupation: "Founder / Agency Operator ($500K–$15M)",
          age: "30–48",
          platforms: ["Instagram", "YouTube", "LinkedIn"],
          biggestFear: "Falling behind competitors using AI, wasting money on another shelfware tool or agency",
          biggestDesire: "A calm, high-margin business that runs smoothly without needing the founder in every conversation",
          pains: "Bought 12 AI subscriptions\nStill doing everything manually\nTeam won't adopt tools\nOverwhelmed by daily AI news",
          dreams: "10+ hours/week back\nConsistent lead follow-up\nRepeatable content & ops systems\nMeasurable revenue lift",
          fbMethod: "AI systems require coding and 47-step automations to work.",
          fbSelf: "I'm not technical enough and don't have time to learn another tool.",
          fbExternal: "My team won't adopt new workflows anyway.",
          fbOther: "Every course or agency just sells hype without implementation.",
          fileNotes: "",
          customDetails: [
            { key: "Revenue Band", value: "$500K – $10M/yr" },
            { key: "Trigger Moment", value: "Missed leads, key team member quitting, hitting a revenue ceiling" },
            { key: "How They Talk", value: "Cut the fluff — just show me what actually works Monday morning." },
          ],
        },
      ],
      products: [
        {
          id: "p1",
          name: "SIMPLE AI Bottleneck Audit & Sprint",
          desc: "30-day implementation sprint installing 3 core revenue & ops AI workflows with your team.",
          solves: "Replaces scattered manual work with calm, adopted systems",
          modalities: ["Done For You", "1-on-1 coaching", "Templates", "Training"],
          perceivedValue: 7500,
          price: 2997,
          status: "Active",
        },
        {
          id: "p2",
          name: "Founder AI Operator Community & Live Critique",
          desc: "Weekly live workflow critiques, peer accountability, and office hours.",
          solves: "Keeps your team shipping workflows every week without stalling",
          modalities: ["Community", "Group coaching", "Critique"],
          perceivedValue: 2400,
          price: 497,
          status: "Active",
        },
        {
          id: "p3",
          name: "The SIMPLE Prompt & SOP Vault",
          desc: "Plug-and-play prompt packs, SOPs, and team onboarding checklists.",
          solves: "Gives your team instant execution playbooks",
          modalities: ["Swipe Files", "AI Prompts", "Case Studies", "Spreadsheets"],
          perceivedValue: 1500,
          price: 297,
          status: "Active",
        },
      ],
      offers: [
        {
          id: "o1",
          name: "AI Simple Accelerator",
          tier: "Core",
          promise: "Replace 15+ hours/week of manual founder bottlenecks with 3 calm, reliable AI systems in 30 days.",
          price: 2997,
          billing: "One-time",
          overridePerceivedValue: 0,
          guarantee: "30-day implementation guarantee — if it doesn't save you 10+ hrs/wk, we keep working free.",
          stack: [
            { productId: "p1", role: "Core" },
            { productId: "p2", role: "Bonus" },
            { productId: "p3", role: "Bonus" },
          ],
        },
      ],
      offerTiers: ["Lead Magnet", "Tripwire", "Core", "High-Ticket", "Continuity"],
      memories: [
        {
          id: "m1",
          title: "Core Philosophy: Diagnose Before Prescribing",
          category: "About Your Business",
          scope: "workspace",
          content: "Never automate chaos. Always fix the single real bottleneck before introducing another AI tool.",
          createdAt: "2026-11-26",
        },
        {
          id: "m2",
          title: "Flagship Proof Point",
          category: "Social Proof & Results",
          scope: "workspace",
          content: "Helped scale LeadGenJay $39K -> $300K+/mo and retained 49 of 50 customers with our Refund Save Funnel.",
          createdAt: "2026-11-26",
        },
      ],
      attachedAssets: ensurePreseededAssets([]),
      chats: [],
      ideas: [],
      hooks: [],
      collections: [],
      projects: [],
      scripts: [],
      brandKit: {
        positioning: "Calm, practical AI workflows for founders who want leverage without hype.",
        voiceNotes: "Short sentences, concrete numbers, zero corporate jargon.",
      },
    };
  }

  function buildDefaultBrain(ws) {
    if (ws && ws.id === "aisimple") {
      return buildAiSimpleSeedBrain(ws);
    }
    return {
      workspace: { id: ws ? ws.id : "workspace", name: ws ? ws.name : "Workspace", tagline: (ws && ws.tagline) || "" },
      personas: [],
      persona: {},
      avatars: [],
      products: [],
      offers: [],
      offerTiers: ["Lead Magnet", "Tripwire", "Core", "High-Ticket", "Continuity"],
      memories: [],
      attachedAssets: ensurePreseededAssets([]),
      chats: [],
      ideas: [],
      hooks: [],
      collections: [],
      projects: [],
      scripts: [],
      brandKit: { positioning: (ws && ws.tagline) || "", voiceNotes: "" },
    };
  }

  function normalizeBrain(raw, ws) {
    const base = buildDefaultBrain(ws);
    if (!raw || typeof raw !== "object") return base;

    const merged = {
      ...base,
      ...raw,
      workspace: {
        id: ws ? ws.id : (raw.workspace && raw.workspace.id) || "workspace",
        name: ws ? ws.name : (raw.workspace && raw.workspace.name) || "Workspace",
        tagline: (ws && ws.tagline) || (raw.workspace && raw.workspace.tagline) || "",
      },
    };

    // Migrate legacy single `persona` into `personas` array seamlessly
    if (!Array.isArray(merged.personas)) {
      merged.personas = [];
    }
    if (merged.personas.length === 0 && raw.persona && typeof raw.persona === "object" && Object.keys(raw.persona).length > 0) {
      const p = deepClone(raw.persona);
      p.id = p.id || "persona_primary";
      p.name = p.name || (ws && ws.id === "aisimple" ? "Andrew Naegele" : (ws ? ws.name + " Founder" : "Primary Founder"));
      p.role = p.role || p.superheroIdentity || "Founder";
      p.voices = Array.isArray(p.voices) ? p.voices : [];
      p.stories = Array.isArray(p.stories) ? p.stories : [];
      p.accountHooks = Array.isArray(p.accountHooks) ? p.accountHooks : [];
      merged.personas = [p];
    }

    // Keep legacy `persona` synced with primary persona so server AI endpoints have full context
    if (merged.personas.length > 0) {
      merged.persona = merged.personas[0];
    } else if (!merged.persona || typeof merged.persona !== "object") {
      merged.persona = {};
    }

    merged.avatars = Array.isArray(merged.avatars) ? merged.avatars : [];
    merged.products = Array.isArray(merged.products) ? merged.products : [];
    merged.offers = Array.isArray(merged.offers) ? merged.offers : [];
    merged.offerTiers = Array.isArray(merged.offerTiers) && merged.offerTiers.length
      ? merged.offerTiers
      : ["Lead Magnet", "Tripwire", "Core", "High-Ticket", "Continuity"];
    merged.memories = Array.isArray(merged.memories) ? merged.memories : [];
    merged.attachedAssets = ensurePreseededAssets(merged.attachedAssets);
    merged.chats = Array.isArray(merged.chats) ? merged.chats : [];
    merged.ideas = Array.isArray(merged.ideas) ? merged.ideas : [];
    merged.hooks = Array.isArray(merged.hooks) ? merged.hooks : [];
    merged.collections = Array.isArray(merged.collections) ? merged.collections : [];
    merged.projects = Array.isArray(merged.projects) ? merged.projects : [];
    merged.scripts = Array.isArray(merged.scripts) ? merged.scripts : [];
    merged.brandKit = (merged.brandKit && typeof merged.brandKit === "object") ? merged.brandKit : { positioning: "", voiceNotes: "" };

    return merged;
  }

  function getBrain(wsId) {
    const id = wsId || _activeWsId;
    const ws = _workspaces.find((w) => w.id === id) || activeWorkspace();
    if (!_brainCache[id]) {
      const cached = readLS(LS_BRAIN_PREFIX + id, null);
      _brainCache[id] = normalizeBrain(cached, ws);
    }
    return _brainCache[id];
  }

  async function loadBrain(wsId) {
    const id = wsId || _activeWsId;
    const ws = _workspaces.find((w) => w.id === id) || activeWorkspace();
    // Hydrate from localStorage first for instant zero-flicker render
    const local = readLS(LS_BRAIN_PREFIX + id, null);
    _brainCache[id] = normalizeBrain(local, ws);

    if (!window.__LIVE_STUDIO__) {
      emit("brain:loaded", { workspaceId: id, brain: _brainCache[id] });
      return _brainCache[id];
    }

    try {
      const res = await api("/api/brain?workspace=" + encodeURIComponent(id));
      if (res && res.brain && typeof res.brain === "object") {
        _brainCache[id] = normalizeBrain(res.brain, ws);
        writeLS(LS_BRAIN_PREFIX + id, _brainCache[id]);
        if (id === _activeWsId) {
          refreshSidebar();
          emit("brain:loaded", { workspaceId: id, brain: _brainCache[id] });
          if (_booted) renderCurrentRoute();
        }
      }
    } catch (err) {
      console.warn("[OL] could not load server brain for", id, err.message);
    }
    return _brainCache[id];
  }

  function saveBrain(patchOrFull, opts) {
    const options = opts || {};
    const id = options.workspaceId || _activeWsId;
    const ws = _workspaces.find((w) => w.id === id) || activeWorkspace();
    const current = getBrain(id);

    const next = options.replace
      ? normalizeBrain(patchOrFull, ws)
      : normalizeBrain({ ...current, ...(patchOrFull || {}) }, ws);

    _brainCache[id] = next;
    writeLS(LS_BRAIN_PREFIX + id, next);
    refreshSidebar();
    emit("brain:saved", { workspaceId: id, brain: next });

    const pushToServer = () => {
      if (!window.__LIVE_STUDIO__) return;
      api("/api/brain", {
        workspaceId: id,
        brain: next,
        syncZeroDrive: options.syncZeroDrive !== false,
      }).catch((err) => {
        toast("Saved locally, server sync warning: " + err.message, "warn");
      });
    };

    if (options.immediate) {
      if (_brainSaveTimer) clearTimeout(_brainSaveTimer);
      pushToServer();
    } else {
      if (_brainSaveTimer) clearTimeout(_brainSaveTimer);
      _brainSaveTimer = setTimeout(pushToServer, 450);
    }

    if (!options.silent) {
      toast(options.message || "Saved to Brain", "ok");
    }
    return next;
  }

  // ------------------------------------------------------------------------
  // 2-Space Routing & Breadcrumb System
  // ------------------------------------------------------------------------
  const VIDEO_ROUTE_PREFIXES = new Set([
    "dashboard",
    "videos",
    "reports",
    "ideas",
    "hooks",
    "collections",
    "seo",
    "analyzer",
    "scripts",
    "projects",
    "channels",
    "socials",
  ]);

  const COS_ROUTE_PREFIXES = new Set([
    "chat",
    "tools",
    "brain",
  ]);

  const ROUTE_LABELS = {
    dashboard: "Dashboard",
    videos: "Videos",
    reports: "Reports",
    ideas: "Ideas",
    hooks: "Swipe Hooks",
    collections: "Collections",
    seo: "Keywords & SEO",
    analyzer: "Reel Analyzer",
    scripts: "Scripts",
    projects: "Projects",
    channels: "Channels",
    socials: "My Socials",
    chat: "Chief of Staff",
    tools: "Software & Tools",
    "tools/presentations": "Presentations",
    "tools/emails": "Emails",
    "tools/socials": "Socials",
    "tools/ads": "Ads",
    "tools/framework": "Framework Builder",
    brain: "Manage Brain",
    "brain/memories": "Memories",
    "brain/personas": "Founder Personas",
    "brain/avatars": "Customer Avatars",
    "brain/offers": "Products & Offers",
    "brain/assets": "Asset Library",
    settings: "Integrations & Health",
  };

  let _activeSpace = "video";
  let _currentRoute = "dashboard";
  let _currentParams = {};
  let _booted = false;
  const _routes = {};

  function spaceForRoute(route) {
    const clean = String(route || "dashboard").replace(/^#?\/?/, "");
    const first = clean.split("/")[0] || "dashboard";
    if (first === "settings") return _activeSpace;
    if (COS_ROUTE_PREFIXES.has(first)) return "cos";
    if (VIDEO_ROUTE_PREFIXES.has(first)) return "video";
    return _activeSpace;
  }

  function registerRoute(pattern, fn) {
    _routes[String(pattern).replace(/^\/+|\/+$/g, "")] = fn;
  }

  function matchRoute(routePath) {
    const clean = String(routePath || "dashboard").replace(/^#?\/+/, "").replace(/\/+$/, "") || "dashboard";
    if (_routes[clean]) {
      return { key: clean, fn: _routes[clean], params: {} };
    }
    const segs = clean.split("/");
    const patterns = Object.keys(_routes);
    for (let i = 0; i < patterns.length; i++) {
      const pat = patterns[i];
      if (!pat.includes(":")) continue;
      const pSegs = pat.split("/");
      if (pSegs.length !== segs.length) continue;
      const params = {};
      let ok = true;
      for (let j = 0; j < pSegs.length; j++) {
        if (pSegs[j].startsWith(":")) {
          params[pSegs[j].slice(1)] = decodeURIComponent(segs[j]);
        } else if (pSegs[j] !== segs[j]) {
          ok = false;
          break;
        }
      }
      if (ok) return { key: pat, fn: _routes[pat], params };
    }
    return null;
  }

  function defaultBreadcrumbFor(route) {
    const clean = String(route || "dashboard").replace(/^#?\/+/, "").replace(/\/+$/, "") || "dashboard";
    const segs = clean.split("/");
    const space = spaceForRoute(clean);
    const rootItem = space === "cos"
      ? { label: "Chief of Staff", route: "chat" }
      : { label: "Video Studio", route: "dashboard" };

    if (clean === "dashboard" || clean === "chat") {
      return [rootItem, { label: activeWorkspace().name }];
    }
    if (clean === "settings") {
      return [rootItem, { label: "Integrations & Health" }];
    }

    const items = [rootItem];
    if (segs[0] === "brain") {
      if (segs.length === 1) {
        items.push({ label: "Manage Brain" });
      } else {
        items.push({ label: "Manage Brain", route: "brain" });
        const two = segs[0] + "/" + segs[1];
        if (segs.length === 2) {
          items.push({ label: ROUTE_LABELS[two] || segs[1] });
        } else {
          items.push({ label: ROUTE_LABELS[two] || segs[1], route: two });
          items.push({ label: decodeURIComponent(segs[2]) });
          if (segs.length >= 5 && segs[3] === "voices") {
            items[items.length - 1].route = two + "/" + segs[2];
            items.push({ label: "Voice: " + decodeURIComponent(segs[4]) });
          }
        }
      }
      return items;
    }

    if (segs[0] === "tools") {
      if (segs.length === 1) {
        items.push({ label: "Software & Tools" });
      } else {
        items.push({ label: "Software & Tools", route: "tools" });
        const two = segs[0] + "/" + segs[1];
        if (segs.length === 2) {
          items.push({ label: ROUTE_LABELS[two] || segs[1] });
        } else {
          items.push({ label: ROUTE_LABELS[two] || segs[1], route: two });
          items.push({ label: decodeURIComponent(segs[segs.length - 1]) });
        }
      }
      return items;
    }

    const first = segs[0];
    if (segs.length === 1) {
      items.push({ label: ROUTE_LABELS[first] || first });
    } else {
      items.push({ label: ROUTE_LABELS[first] || first, route: first });
      items.push({ label: decodeURIComponent(segs[1]) });
    }
    return items;
  }

  function setBreadcrumb(items) {
    const el = document.getElementById("top-breadcrumb");
    if (!el) return;
    const list = Array.isArray(items) && items.length ? items : defaultBreadcrumbFor(_currentRoute);
    el.innerHTML = list
      .map((item, idx) => {
        const isLast = idx === list.length - 1;
        const sep = idx > 0 ? '<span class="breadcrumb-sep" aria-hidden="true">/</span>' : "";
        if (!isLast && item.route) {
          return `${sep}<button type="button" class="breadcrumb-link" data-bc-route="${esc(item.route)}">${esc(item.label)}</button>`;
        }
        return `${sep}<span class="${isLast ? "breadcrumb-current" : "muted"}">${esc(item.label)}</span>`;
      })
      .join("");

    el.querySelectorAll("[data-bc-route]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.getAttribute("data-bc-route")));
    });
  }

  function setSpace(space, opts) {
    const next = space === "cos" ? "cos" : "video";
    _activeSpace = next;
    refreshSidebar();
    const options = opts || {};
    if (options.navigate !== false) {
      navigate(next === "cos" ? "chat" : "dashboard");
    }
  }

  function navigate(route, params) {
    const clean = String(route || "dashboard").replace(/^#?\/+/, "").replace(/\/+$/, "") || "dashboard";
    _currentRoute = clean;
    _currentParams = params || {};
    _activeSpace = spaceForRoute(clean);

    const targetHash = "#/" + clean;
    if (location.hash !== targetHash) {
      history.pushState(null, "", targetHash);
    }

    document.body.classList.remove("sidebar-mobile-open");
    refreshSidebar();
    setBreadcrumb(defaultBreadcrumbFor(clean));
    renderCurrentRoute();
    emit("route:change", { route: clean, space: _activeSpace, params: _currentParams });
  }

  function renderCurrentRoute() {
    const mount = document.getElementById("app-main");
    if (!mount) return;
    const matched = matchRoute(_currentRoute);
    if (matched && typeof matched.fn === "function") {
      try {
        matched.fn(mount, { ...matched.params, ..._currentParams }, _currentRoute);
      } catch (err) {
        console.error("[OL] route render error:", _currentRoute, err);
        mount.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">!</div>
            <div class="empty-title">Could not render view</div>
            <div class="empty-sub">${esc(err && err.message ? err.message : String(err))}</div>
            <button type="button" class="btn btn-primary" onclick="OL.navigate('dashboard')">Return to Dashboard</button>
          </div>
        `;
      }
    } else {
      mount.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">◈</div>
          <div class="empty-title">${esc(ROUTE_LABELS[_currentRoute] || _currentRoute)}</div>
          <div class="empty-sub">This workspace view is loading or not yet registered.</div>
          <button type="button" class="btn btn-primary" onclick="OL.navigate('dashboard')">Back to Dashboard</button>
        </div>
      `;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // ------------------------------------------------------------------------
  // Video Breakdown Studio Overlay
  // ------------------------------------------------------------------------
  function openVideoBreakdown(videoOrShortCode) {
    const root = document.getElementById("video-breakdown-root");
    if (!root) return;

    let video = null;
    if (typeof videoOrShortCode === "string") {
      video = getWorkspaceRows().find((r) => r.shortCode === videoOrShortCode)
        || hydratedReels.find((r) => r.shortCode === videoOrShortCode)
        || null;
    } else if (videoOrShortCode && typeof videoOrShortCode === "object") {
      video = videoOrShortCode;
    }

    if (!video) {
      toast("Video not found in this workspace.", "warn");
      return;
    }

    if (typeof window.OL.renderVideoBreakdown === "function") {
      window.OL.renderVideoBreakdown(root, video);
      return;
    }

    // Clean built-in fallback until video_studio.js registers its full 2-column studio
    root.innerHTML = `
      <div class="breakdown-overlay" id="ol-bd-overlay">
        <div class="breakdown-dialog" role="dialog" aria-modal="true" aria-label="Video Breakdown Studio">
          <div class="breakdown-topbar">
            <div style="display:flex;align-items:center;gap:10px;min-width:0">
              <span class="badge badge-gold">${esc((Number(video.ratio) || 1).toFixed(1))}× median</span>
              <strong class="truncate">${esc(video.hook || video.title || "Video Breakdown")}</strong>
            </div>
            <button type="button" class="btn btn-sm" id="ol-bd-close">Close</button>
          </div>
          <div class="breakdown-grid">
            <div class="breakdown-media-col">
              ${video.thumb || video.thumbUrl
                ? `<img src="${esc(video.thumbUrl || ("thumbs/" + video.thumb))}" alt="" style="border-radius:12px;width:100%;object-fit:cover">`
                : `<div class="card card-muted" style="text-align:center;padding:48px 16px">No preview image</div>`}
              <div class="kv-list">
                <div class="kv-row"><span class="muted">Creator</span><strong>@${esc(video.creator_username || video.creator_handle || "creator")}</strong></div>
                <div class="kv-row"><span class="muted">Views</span><strong class="mono">${esc(fmtNum(video.plays))}</strong></div>
                <div class="kv-row"><span class="muted">Likes</span><strong class="mono">${esc(fmtNum(video.likes))}</strong></div>
                <div class="kv-row"><span class="muted">Duration</span><strong class="mono">${esc(fmtDuration(video.duration))}</strong></div>
              </div>
              ${video.url ? `<a class="btn btn-primary btn-block" href="${esc(video.url)}" target="_blank" rel="noopener">Open Original Video ↗</a>` : ""}
            </div>
            <div class="breakdown-analysis-col">
              <div class="card">
                <div class="card-title">Transcript</div>
                <p class="card-sub" style="margin-top:10px;white-space:pre-wrap">${esc(video.transcript || video.caption || "No transcript captured yet.")}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const overlay = document.getElementById("ol-bd-overlay");
    const closeBtn = document.getElementById("ol-bd-close");
    if (closeBtn) closeBtn.addEventListener("click", closeVideoBreakdown);
    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) closeVideoBreakdown();
      });
    }
  }

  function closeVideoBreakdown() {
    const root = document.getElementById("video-breakdown-root");
    if (root) root.innerHTML = "";
    const vsOverlay = document.getElementById("vs-breakdown-overlay");
    if (vsOverlay) vsOverlay.remove();
  }

  // ------------------------------------------------------------------------
  // Theme & Sidebar UI Sync
  // ------------------------------------------------------------------------
  function setTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    writeLS(LS_THEME, next);
    const moon = document.getElementById("theme-icon-moon");
    const sun = document.getElementById("theme-icon-sun");
    if (moon) moon.hidden = next === "dark";
    if (sun) sun.hidden = next !== "dark";
  }

  function toggleTheme() {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  }

  function closeWorkspaceMenu() {
    const menu = document.getElementById("ws-menu");
    const trigger = document.getElementById("ws-trigger");
    if (menu) menu.hidden = true;
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  }

  function openCreateWorkspaceModal() {
    closeWorkspaceMenu();
    openModal({
      title: "Create New Workspace",
      subtitle: "Each workspace is 100% isolated — its own channels, videos, Brain, personas, offers, and chat threads.",
      width: 500,
      bodyHtml: `
        <form id="ol-create-ws-form">
          <div class="form-group">
            <label class="form-label" for="new-ws-name">Workspace / Brand Name</label>
            <input class="form-input" id="new-ws-name" name="name" placeholder="e.g., Betty C Buffering" required autofocus>
          </div>
          <div class="form-group">
            <label class="form-label" for="new-ws-tagline">Short Tagline / Focus</label>
            <input class="form-input" id="new-ws-tagline" name="tagline" placeholder="e.g., Short-form growth & creator offers">
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="new-ws-accent">Badge Color</label>
              <select class="form-select" id="new-ws-accent" name="accent">
                <option value="#ffc71d">AI Simple Gold</option>
                <option value="#18181b">Executive Charcoal</option>
                <option value="#1d4ed8">Editorial Blue</option>
                <option value="#15803d">Forest Green</option>
                <option value="#6d28d9">Deep Violet</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="new-ws-ig">Primary Handle (optional)</label>
              <input class="form-input" id="new-ws-ig" name="instagram" placeholder="@yourhandle">
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-ghost" id="cancel-create-ws">Cancel</button>
            <button type="submit" class="btn btn-primary">Create Isolated Workspace</button>
          </div>
        </form>
      `,
      onMount(box) {
        const cancel = box.querySelector("#cancel-create-ws");
        if (cancel) cancel.addEventListener("click", closeModal);
        const form = box.querySelector("#ol-create-ws-form");
        if (form) {
          form.addEventListener("submit", (e) => {
            e.preventDefault();
            const fd = new FormData(form);
            const accent = String(fd.get("accent") || "#ffc71d");
            const accentInk = accent === "#ffc71d" ? "#18181b" : "#ffffff";
            try {
              createWorkspace({
                name: fd.get("name"),
                tagline: fd.get("tagline"),
                accent,
                accentInk,
                instagram: fd.get("instagram"),
              });
              closeModal();
            } catch (err) {
              toast(err.message, "error");
            }
          });
        }
      },
    });
  }

  function refreshSidebar() {
    const ws = activeWorkspace();
    const brain = getBrain(ws.id);
    const rows = getWorkspaceRows(ws);

    // Workspace trigger
    const badge = document.getElementById("ws-active-badge");
    const nameEl = document.getElementById("ws-active-name");
    if (badge) {
      badge.textContent = ws.initials;
      badge.style.background = ws.accent;
      badge.style.color = ws.accentInk;
    }
    if (nameEl) nameEl.textContent = ws.name;

    // Workspace dropdown options
    const optsEl = document.getElementById("ws-options");
    const countForWs = (w) => {
      if (window.OL && typeof window.OL.getStudioVideoCount === "function") {
        try {
          const n = window.OL.getStudioVideoCount(w);
          if (Number.isFinite(n)) return n;
        } catch (_) {}
      }
      const targetWs = w || ws;
      const baseRows = getWorkspaceRows(targetWs);
      const targetBrain = targetWs && targetWs.id ? getBrain(targetWs.id) : brain;
      const vs = targetBrain && targetBrain.videoStudio && typeof targetBrain.videoStudio === "object"
        ? targetBrain.videoStudio
        : {};
      const removed = new Set((Array.isArray(vs.removedCreators) ? vs.removedCreators : []).map((h) => String(h || "").toLowerCase().replace(/^@/, "")));
      const added = Array.isArray(vs.addedVideos) ? vs.addedVideos : [];
      const seen = new Set();
      [...added, ...baseRows].forEach((r) => {
        if (!r || typeof r !== "object") return;
        const sc = String(r.shortCode || r.id || "").trim();
        if (!sc) return;
        const handle = String(r.creator_handle || r.creator_username || r.handle || "").toLowerCase().replace(/^@/, "");
        if (handle && removed.has(handle)) return;
        seen.add(sc);
      });
      return seen.size;
    };
    if (optsEl) {
      optsEl.innerHTML = _workspaces
        .map((w) => {
          const isActive = w.id === ws.id;
          const count = countForWs(w);
          return `
            <button type="button" class="ws-option ${isActive ? "active" : ""}" data-ws-id="${esc(w.id)}" role="menuitem">
              <span class="ws-badge" style="background:${esc(w.accent)};color:${esc(w.accentInk)}">${esc(w.initials)}</span>
              <span class="ws-option-meta">
                <span class="ws-option-name">${esc(w.name)}</span>
                <span class="ws-option-sub">${count} video${count === 1 ? "" : "s"}${w.isCustom ? " · custom" : ""}</span>
              </span>
              ${isActive ? '<span class="ws-option-check" aria-hidden="true">✓</span>' : ""}
            </button>
          `;
        })
        .join("");

      optsEl.querySelectorAll("[data-ws-id]").forEach((btn) => {
        btn.addEventListener("click", () => switchWorkspace(btn.getAttribute("data-ws-id")));
      });
    }

    // 2-Space Switcher & Panels
    document.querySelectorAll("#space-switcher [data-space]").forEach((btn) => {
      const active = btn.getAttribute("data-space") === _activeSpace;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    const videoPanel = document.getElementById("nav-space-video");
    const cosPanel = document.getElementById("nav-space-cos");
    if (videoPanel) videoPanel.hidden = _activeSpace !== "video";
    if (cosPanel) cosPanel.hidden = _activeSpace !== "cos";

    // Nav Badges
    const vidCountEl = document.getElementById("nav-count-videos");
    if (vidCountEl) vidCountEl.textContent = String(countForWs(ws));

    const ideaCountEl = document.getElementById("nav-count-ideas");
    if (ideaCountEl) ideaCountEl.textContent = String((brain.ideas || []).length);

    // Active Nav Item Highlight
    document.querySelectorAll(".app-sidebar [data-route]").forEach((btn) => {
      const r = btn.getAttribute("data-route");
      const exact = _currentRoute === r;
      const prefixMatch = r !== "brain" && r !== "tools" && r !== "dashboard" && _currentRoute.startsWith(r + "/");
      const isBrainExact = r === "brain" && _currentRoute === "brain";
      const isToolsMatch = r === "tools" && (_currentRoute === "tools" || _currentRoute.startsWith("tools/"));
      btn.classList.toggle("active", exact || prefixMatch || isBrainExact || isToolsMatch);
    });

    // Recent Chats List (Chief of Staff sidebar)
    const chatsEl = document.getElementById("sidebar-recent-chats");
    if (chatsEl) {
      const chats = (brain.chats || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (!chats.length) {
        chatsEl.innerHTML = `<div class="recent-chat-empty">No chats in ${esc(ws.name)} yet</div>`;
      } else {
        chatsEl.innerHTML = chats
          .slice(0, 12)
          .map((ch) => {
            const active = _currentRoute === "chat/" + ch.id || (_currentRoute === "chat" && _currentParams.chatId === ch.id);
            return `
              <button type="button" class="recent-chat-item ${active ? "active" : ""}" data-chat-id="${esc(ch.id)}" title="${esc(ch.title || "Untitled Chat")}">
                <span class="recent-chat-title">${esc(ch.title || "Untitled Chat")}</span>
              </button>
            `;
          })
          .join("");
        chatsEl.querySelectorAll("[data-chat-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const cid = btn.getAttribute("data-chat-id");
            navigate("chat/" + cid, { chatId: cid });
          });
        });
      }
    }

    // Context-aware Topbar Quick Action
    const qaBtn = document.getElementById("topbar-quick-action");
    if (qaBtn) {
      if (_activeSpace === "cos") {
        qaBtn.textContent = "＋ New Chat";
        qaBtn.dataset.action = "new-chat";
      } else {
        qaBtn.textContent = "＋ Add Video URL";
        qaBtn.dataset.action = "add-video";
      }
    }
  }

  // ------------------------------------------------------------------------
  // Live Studio & AI Status Probe
  // ------------------------------------------------------------------------
  let _aiStatus = { checked: false, live: false, default: null, providers: {} };

  async function probeAiStatus() {
    const dot = document.getElementById("sidebar-ai-status");
    try {
      const res = await api("/api/ai/status", undefined, { timeout: 8000 });
      window.__LIVE_STUDIO__ = true;
      _aiStatus = { checked: true, live: true, online: true, ...res };
      const providerReady = Array.isArray(res.providers) && res.providers.some((p) => p && p.ready);
      const hasProvider = Boolean(
        res.default ||
        Number(res.bridgeCount || 0) > 0 ||
        providerReady ||
        res.claude ||
        res.codex ||
        res.gemini ||
        res.anthropic ||
        res.anthropic_api ||
        res.openai ||
        res.openai_api ||
        res.openrouter ||
        res.fal
      );
      if (dot) {
        dot.classList.remove("warn", "off");
        dot.classList.add(hasProvider ? "ok" : "warn");
        dot.title = res.degradedQuota
          ? "Server connected — cloud storage quota throttled (check Settings → AI Engine & Bridge)"
          : (hasProvider ? ("Live AI ready (" + (res.default || "connected") + ")") : "Server connected — configure Local Bridge or Backup AI");
      }
      emit("ai:status", _aiStatus);
      // Hydrate active workspace brain from server once live studio confirmed
      loadBrain(_activeWsId);
    } catch (_) {
      // Fallback health probe so a transient AI status 500/timeout during cold start never drops live mode
      let serverAlive = false;
      try {
        const h = await api("/api/health", undefined, { timeout: 4500 });
        serverAlive = Boolean(h && h.ok);
      } catch (__) {}
      if (serverAlive) {
        window.__LIVE_STUDIO__ = true;
        _aiStatus = { checked: true, live: true, online: true, default: null, degradedQuota: true };
        if (dot) {
          dot.classList.remove("ok", "off");
          dot.classList.add("warn");
          dot.title = "Server online — AI status temporarily throttled (check Settings → AI Engine & Bridge)";
        }
        emit("ai:status", _aiStatus);
        loadBrain(_activeWsId);
      } else {
        _aiStatus = { checked: true, live: false, online: false, default: null };
        if (dot) {
          dot.classList.remove("ok");
          dot.classList.add("warn");
          dot.title = "Offline static mode — connect to Outlier Lab server for live AI";
        }
        emit("ai:status", _aiStatus);
      }
    }
    return _aiStatus;
  }

  // ------------------------------------------------------------------------
  // Shell Event Wiring & Boot
  // ------------------------------------------------------------------------
  function bindShellEvents() {
    // Workspace dropdown
    const wsTrigger = document.getElementById("ws-trigger");
    const wsMenu = document.getElementById("ws-menu");
    if (wsTrigger && wsMenu) {
      wsTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = wsMenu.hidden;
        wsMenu.hidden = !willOpen;
        wsTrigger.setAttribute("aria-expanded", willOpen ? "true" : "false");
      });
      document.addEventListener("click", (e) => {
        if (!wsMenu.hidden && !wsMenu.contains(e.target) && !wsTrigger.contains(e.target)) {
          closeWorkspaceMenu();
        }
      });
    }

    const createWsBtn = document.getElementById("open-create-ws");
    if (createWsBtn) createWsBtn.addEventListener("click", openCreateWorkspaceModal);

    // 2-Space switcher
    document.querySelectorAll("#space-switcher [data-space]").forEach((btn) => {
      btn.addEventListener("click", () => setSpace(btn.getAttribute("data-space")));
    });

    // Sidebar route buttons
    document.querySelectorAll(".app-sidebar [data-route]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.getAttribute("data-route")));
    });

    // + New Chat CTA in Chief of Staff sidebar
    const newChatBtn = document.getElementById("sidebar-new-chat");
    if (newChatBtn) {
      newChatBtn.addEventListener("click", () => navigate("chat", { fresh: true, ts: Date.now() }));
    }

    // Brand Home Link
    const brandHome = document.getElementById("brand-home-link");
    if (brandHome) {
      brandHome.addEventListener("click", (e) => {
        e.preventDefault();
        navigate(_activeSpace === "cos" ? "chat" : "dashboard");
      });
    }

    // Sidebar collapse (desktop) & mobile drawer
    const collapseBtn = document.getElementById("sidebar-collapse-btn");
    const expandBtn = document.getElementById("sidebar-expand-btn");
    const mobileBtn = document.getElementById("mobile-menu-btn");
    const backdrop = document.getElementById("sidebar-backdrop");

    if (collapseBtn) {
      collapseBtn.addEventListener("click", () => {
        document.body.classList.add("sidebar-collapsed");
        writeLS(LS_SIDEBAR_COLLAPSED, true);
      });
    }
    if (expandBtn) {
      expandBtn.addEventListener("click", () => {
        document.body.classList.remove("sidebar-collapsed");
        writeLS(LS_SIDEBAR_COLLAPSED, false);
      });
    }
    if (mobileBtn) {
      mobileBtn.addEventListener("click", () => document.body.classList.toggle("sidebar-mobile-open"));
    }
    if (backdrop) {
      backdrop.addEventListener("click", () => document.body.classList.remove("sidebar-mobile-open"));
    }

    // Topbar Quick Action
    const qaBtn = document.getElementById("topbar-quick-action");
    if (qaBtn) {
      qaBtn.addEventListener("click", () => {
        if (qaBtn.dataset.action === "new-chat") {
          navigate("chat", { fresh: true, ts: Date.now() });
        } else if (typeof window.OL.openAddVideoModal === "function") {
          window.OL.openAddVideoModal();
        } else {
          emit("quick-add", { space: _activeSpace });
        }
      });
    }

    // Theme Toggle
    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) themeBtn.addEventListener("click", toggleTheme);

    // Global Esc handler for modal & breakdown overlay
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.isOpen === "function" && window.OLBridgeConnectModal.isOpen()) {
        window.OLBridgeConnectModal.close();
        return;
      }
      const modalRoot = document.getElementById("app-modal-root");
      if (modalRoot && modalRoot.innerHTML.trim()) {
        closeModal();
        return;
      }
      const bdRoot = document.getElementById("video-breakdown-root");
      if (bdRoot && bdRoot.innerHTML.trim()) {
        closeVideoBreakdown();
        return;
      }
      closeWorkspaceMenu();
      document.body.classList.remove("sidebar-mobile-open");
    });

    // Hash routing sync
    window.addEventListener("hashchange", () => {
      if (window.OLBridgeConnectModal && typeof window.OLBridgeConnectModal.isOpen === "function" && window.OLBridgeConnectModal.isOpen()) {
        window.OLBridgeConnectModal.close();
      }
      const next = (location.hash || "#/dashboard").replace(/^#\/?/, "") || "dashboard";
      if (next !== _currentRoute) {
        _currentRoute = next;
        _currentParams = {};
        _activeSpace = spaceForRoute(next);
        refreshSidebar();
        setBreadcrumb(defaultBreadcrumbFor(next));
        renderCurrentRoute();
        emit("route:change", { route: next, space: _activeSpace, params: _currentParams });
      }
    });
  }

  function boot() {
    if (_booted) return;
    _booted = true;

    // Apply saved theme & sidebar state
    setTheme(readLS(LS_THEME, "light"));
    if (readLS(LS_SIDEBAR_COLLAPSED, false)) {
      document.body.classList.add("sidebar-collapsed");
    }

    bindShellEvents();

    // Hydrate initial route from hash
    const initialRoute = (location.hash || "#/dashboard").replace(/^#\/?/, "") || "dashboard";
    _currentRoute = initialRoute;
    _activeSpace = spaceForRoute(initialRoute);
    if (!location.hash) {
      history.replaceState(null, "", "#/" + initialRoute);
    }

    refreshSidebar();
    setBreadcrumb(defaultBreadcrumbFor(initialRoute));
    renderCurrentRoute();
    probeAiStatus();
  }

  // ------------------------------------------------------------------------
  // Export Clean Global Namespace: window.OL
  // ------------------------------------------------------------------------
  window.OL = {
    // Version & Meta
    version: "2.0.0",
    meta: rawMeta,
    config: rawConfig,
    data: {
      creators: hydratedCreators,
      reels: hydratedReels,
      ownSocials: hydratedOwnSocials,
      scopes: hydratedScopes,
      collections: hydratedCollections,
      research: hydratedResearch,
      singleVideos: runtimeSingleVideos,
    },

    // Constants
    DEFAULT_WORKSPACES,
    OFFER_MODALITIES,
    MODALITY_TIER_MAP,
    MEMORY_CATEGORIES,
    PRESEEDED_ASSETS,
    STORYTELLING_FORMATS,
    calcModalityLeverage,

    // Workspaces
    get workspaces() { return _workspaces; },
    get activeWorkspaceId() { return _activeWsId; },
    activeWorkspace,
    switchWorkspace,
    createWorkspace,
    updateWorkspace,
    deleteWorkspace,
    getWorkspaceCreators,
    getWorkspaceRows,
    getWorkspaceVideos: getWorkspaceRows,
    getWorkspaceOwnSocials,
    addSingleVideo,
    addWorkspaceCreator,

    // Brain Store
    getBrain,
    loadBrain,
    saveBrain,
    ensurePreseededAssets,

    // Routing & Spaces
    routes: _routes,
    get activeSpace() { return _activeSpace; },
    get currentRoute() { return _currentRoute; },
    registerRoute,
    navigate,
    setSpace,
    setBreadcrumb,
    renderCurrentRoute,

    // Overlays & Shell UI
    openModal,
    closeModal,
    openBridgeConnectModal,
    maybeOpenBridgeConnectModal,
    isBridgeRequiredError,
    openCreateWorkspaceModal,
    openVideoBreakdown,
    closeVideoBreakdown,
    renderVideoBreakdown: null, // Overridden by video_studio.js
    openAddVideoModal: null,    // Overridden by video_studio.js
    refreshSidebar,
    setTheme,
    toggleTheme,

    // AI / Live Status
    get aiStatus() { return _aiStatus; },
    probeAiStatus,

    // Utilities
    esc,
    extractMessage,
    fmtNum,
    fmtPct,
    fmtDuration,
    fmtCurrency,
    relDate,
    uid,
    slugify,
    initialsOf,
    deepClone,
    toast,
    api,
    pollAsyncAiJob,
    copyText,
    downloadFile,
    on,
    emit,
    boot,
  };
})();
