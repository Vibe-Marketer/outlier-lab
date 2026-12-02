/* Outlier Lab — Software & Tools Hub + 5 Dedicated Full-Page Tool Workspaces */
(function () {
  'use strict';

  const OL = window.OL;
  if (!OL || typeof OL.registerRoute !== 'function') {
    console.warn('[tools] window.OL not ready');
    return;
  }

  // ───────────────────────── SCOPED STYLES ─────────────────────────
  function ensureStyles() {
    if (document.getElementById('ol-tools-styles')) return;
    const style = document.createElement('style');
    style.id = 'ol-tools-styles';
    style.textContent = `
      .tl-page { max-width: 1180px; margin: 0 auto; padding: 24px 28px 56px; font-family: 'Manrope', -apple-system, BlinkMacSystemFont, sans-serif; color: var(--charcoal, #1f1f1f); }
      .tl-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 22px; }
      .tl-title { font-family: 'Sora', sans-serif; font-size: 26px; font-weight: 500; letter-spacing: -0.04em; margin: 0; line-height: 1.15; }
      .tl-subtitle { font-size: 14px; color: #686469; margin: 6px 0 0; line-height: 1.45; }
      .tl-section-label { font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #7b777c; margin: 22px 0 12px; }

      .tl-hub-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
      @media (max-width: 980px) { .tl-hub-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 640px) { .tl-hub-grid { grid-template-columns: 1fr; } }

      .tl-hub-card { background: var(--surface, #fff); border: 1px solid rgba(31,31,31,0.1); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; gap: 16px; cursor: pointer; transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s; }
      .tl-hub-card:hover { border-color: rgba(31,31,31,0.28); box-shadow: 0 8px 24px rgba(0,0,0,0.06); transform: translateY(-2px); }
      .tl-icon-badge { width: 44px; height: 44px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 800; }

      /* Split rail layout (260px rail + main canvas) */
      .tl-split { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 20px; align-items: start; }
      @media (max-width: 900px) { .tl-split { grid-template-columns: 1fr; } }
      .tl-rail { background: var(--surface, #fff); border: 1px solid rgba(31,31,31,0.1); border-radius: 16px; padding: 14px; position: sticky; top: 16px; }
      .tl-rail-list { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; max-height: 520px; overflow-y: auto; }
      .tl-rail-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 10px; border-radius: 10px; cursor: pointer; font-size: 13px; border: 1px solid transparent; transition: background 0.12s, border-color 0.12s; }
      .tl-rail-item:hover { background: #f7f6f1; }
      .tl-rail-item.is-active { background: var(--yellow-tint, #fff8da); border-color: rgba(255,199,29,0.65); font-weight: 700; }

      .tl-card { background: var(--surface, #fff); border: 1px solid rgba(31,31,31,0.1); border-radius: 16px; padding: 20px; }
      .tl-card--soft { background: var(--paper, #f5f4ef); border-color: rgba(31,31,31,0.08); }
      .tl-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
      .tl-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
      @media (max-width: 860px) { .tl-grid-2, .tl-grid-3 { grid-template-columns: 1fr; } }

      .tl-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.14); background: #fff; color: #1f1f1f; font: 600 13px/1.2 'Manrope', sans-serif; cursor: pointer; transition: all 0.14s; white-space: nowrap; }
      .tl-btn:hover { background: #f8f7f3; border-color: rgba(31,31,31,0.28); }
      .tl-btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .tl-btn--primary { background: var(--yellow, #ffc71d); border-color: var(--yellow, #ffc71d); color: #151515; font-weight: 700; }
      .tl-btn--primary:hover { background: var(--yellow-hover, #f0b800); border-color: var(--yellow-hover, #f0b800); }
      .tl-btn--dark { background: var(--charcoal, #1f1f1f); border-color: var(--charcoal, #1f1f1f); color: #fff; }
      .tl-btn--ghost { background: transparent; border-color: transparent; color: #555; }
      .tl-btn--ghost:hover { background: rgba(31,31,31,0.06); color: #1f1f1f; }
      .tl-btn--sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }

      .tl-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #f2f1ec; color: #464347; }
      .tl-pill--warn { background: var(--yellow-soft, #fff2ba); color: var(--yellow-ink, #856000); }
      .tl-pill--lav { background: var(--lavender, #f0e5ff); color: #5b2d99; }
      .tl-pill--ok { background: var(--sage, #eaf3e3); color: #21603d; }
      .tl-pill--dark { background: #1f1f1f; color: #fff; }

      .tl-field { margin-bottom: 14px; }
      .tl-field label { display: block; font-size: 12px; font-weight: 700; color: #3c393d; margin-bottom: 5px; }
      .tl-input, .tl-textarea, .tl-select { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.16); background: #fff; font: 400 13.5px/1.45 'Manrope', sans-serif; color: #1f1f1f; outline: none; }
      .tl-input:focus, .tl-textarea:focus, .tl-select:focus { border-color: #1f1f1f; box-shadow: 0 0 0 3px rgba(255,199,29,0.28); }
      .tl-textarea { min-height: 92px; resize: vertical; }

      .tl-subnav { display: flex; flex-wrap: wrap; gap: 6px; border-bottom: 1px solid rgba(31,31,31,0.1); margin-bottom: 20px; }
      .tl-subnav button { padding: 10px 14px; font: 600 13px/1.2 'Manrope', sans-serif; color: #686469; background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer; margin-bottom: -1px; }
      .tl-subnav button:hover { color: #1f1f1f; }
      .tl-subnav button.is-active { color: #1f1f1f; border-bottom-color: #1f1f1f; font-weight: 700; }

      /* Horizontal step rail for Ads */
      .tl-steps { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin-bottom: 20px; }
      @media (max-width: 820px) { .tl-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .tl-step { text-align: left; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(31,31,31,0.12); background: #fff; cursor: pointer; transition: all 0.14s; }
      .tl-step:hover { border-color: #1f1f1f; }
      .tl-step.is-active { background: var(--charcoal, #1f1f1f); border-color: var(--charcoal, #1f1f1f); color: #fff; }
      .tl-step-num { font-family: 'Space Mono', monospace; font-size: 11px; opacity: 0.7; display: block; margin-bottom: 3px; }
      .tl-step-lbl { font-size: 13px; font-weight: 700; }

      .tl-sec-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
      .tl-sec-pill { padding: 5px 11px; border-radius: 999px; border: 1px solid rgba(31,31,31,0.14); background: #fff; font: 600 12px/1.2 'Manrope', sans-serif; cursor: pointer; }
      .tl-sec-pill:hover, .tl-sec-pill.is-active { background: var(--yellow-tint, #fff8da); border-color: var(--yellow, #ffc71d); }

      .tl-format-card { background: #fff; border: 1px solid rgba(31,31,31,0.1); border-radius: 14px; padding: 16px; cursor: pointer; transition: all 0.14s; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
      .tl-format-card:hover { border-color: #1f1f1f; transform: translateY(-1px); box-shadow: 0 5px 18px rgba(0,0,0,0.05); }

      .tl-slide-card { background: #fff; border: 1px solid rgba(31,31,31,0.12); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
      .tl-selectable { padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(31,31,31,0.12); background: #fff; cursor: pointer; display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.45; }
      .tl-selectable.is-picked { background: var(--yellow-tint, #fff8da); border-color: #d4a300; }
      .tl-empty { text-align: center; padding: 36px 20px; border: 1px dashed rgba(31,31,31,0.18); border-radius: 14px; color: #686469; background: #fff; }
      .tl-mono { font-family: 'Space Mono', monospace; font-size: 12px; }
    `;
    document.head.appendChild(style);
  }

  // ───────────────────────── FALLBACK CONSTANTS ─────────────────────────
  const CAROUSEL_VISUAL_STYLES = [
    'Editorial Minimalist', 'Bold Yellow Typographic', 'Dark Mode Neon Accent', 'Swiss Grid Magazine',
    'Hand-Drawn Whiteboard', 'Apple Notes Screenshot', 'Tweet / Thread Card', 'Polaroid Story Scrapbook',
    'Brutalist High-Contrast', 'Newspaper Broadsheet', 'Blueprint Technical Sketch', 'Warm Paper Serif',
    'Split Before/After', 'Checklist Scorecard', 'Data Chart Spotlight', 'Comic Strip Panels',
    'Sticky Note Collage', 'Cinema Widescreen Stills', 'Luxury Monochrome Gold', 'Pastel Soft Cards',
    'Terminal / Code Window', 'iMessage Chat Bubbles', 'Calendar / Timeline Strip', 'Mind-Map Flow Diagram',
    'Highlighter Annotated Doc', 'Podcast Waveform Quote', 'Book Page Margin Notes', 'Product Teardown Callout',
    'Comparison Matrix Grid', 'Myth vs Reality Duo', 'Founder Portrait + Pullquote', 'Retro Zine Halftone',
    'Clean SaaS UI Mockup', 'Step-by-Step Numbered Cards', 'Case Study Receipt / Metric', 'Handwritten Journal Entry',
  ];

  const FALLBACK_STORYTELLING_FORMATS = [
    { id: 'epiphany-bridge', name: 'Epiphany Bridge', category: 'Story', summary: 'Take the viewer through the exact moment a belief shifted and a new mechanism clicked.', example: 'I wasted $18K on complex automations until a 2-hour launch crash showed me a 3-step fix.', hookGuide: 'Open in the middle of the tension or costly wall.', bodyGuide: 'Walk through the struggle, the turning point, and the new simple mechanism.', ctaGuide: 'Invite viewers who want the same shift to comment or click.', questions: ['What wall did you hit?', 'What single insight broke the stalemate?', 'What proof followed immediately?'] },
    { id: 'contrarian-myth-buster', name: 'Contrarian Myth-Buster', category: 'Authority', summary: 'Challenge a widely repeated piece of bad industry advice with concrete proof.', example: 'Stop posting 3 times a day — here is why 2 sharp videos a week outperformed 90.', hookGuide: 'Call out the sacred cow in the first 3 seconds.', bodyGuide: 'Explain why the common rule fails, show the counter-mechanism, prove it.', ctaGuide: 'Point to your checklist or assessment.', questions: ['What bad advice hurts your audience?', 'What actually works instead?'] },
    { id: 'before-mechanism-after', name: 'Before → Mechanism → After', category: 'Proof', summary: 'Show a tangible client transformation anchored on your proprietary system.', example: 'From $39K/mo chaos to $300K+/mo calm systems in 90 days.', hookGuide: 'Lead with the stark before-and-after numbers.', bodyGuide: 'Isolate the 1–3 steps of the mechanism that bridged the gap.', ctaGuide: 'Offer the breakdown or audit.', questions: ['What were the before metrics?', 'What exact mechanism caused the jump?'] },
    { id: 'us-vs-them', name: 'Us vs. Them Polarization', category: 'Polarity', summary: 'Draw a clear line between outdated industry habits and your smarter operating philosophy.', example: 'Tool hoarders collect 40 prompts. Operators install 1 reliable workflow.', hookGuide: 'Contrast two clear archetypes in one sentence.', bodyGuide: 'Show 3 concrete differences in daily behavior and outcomes.', ctaGuide: 'Invite viewers to join the smarter side.', questions: ['Who is the enemy habit?', 'What defines your tribe?'] },
    { id: 'mistake-diagnosis', name: 'The Hidden Bottleneck Diagnosis', category: 'Educational', summary: 'Diagnose why smart people stay stuck even when they work hard.', example: 'Your funnel is not broken — your first 5 seconds are leaking 80% of buyers.', hookGuide: 'Name the silent leak costing them results.', bodyGuide: 'Show how to spot it in 60 seconds and fix it fast.', ctaGuide: 'Comment keyword for the diagnostic sheet.', questions: ['What symptom do they misdiagnose?', 'What is the root cause?'] },
    { id: 'hard-lesson-confession', name: 'Expensive Lesson Confession', category: 'Story', summary: 'Share a real mistake you made so the audience avoids paying the same tuition.', example: 'This single hiring mistake cost me $60K and 4 months — here is the rule I use now.', hookGuide: 'Own the painful mistake openly upfront.', bodyGuide: 'Unpack what went wrong and distill the 1 unbreakable rule.', ctaGuide: 'Save this so you never repeat it.', questions: ['What cost you time or money?', 'What rule protects you now?'] },
    { id: 'rapid-listicle', name: 'Rapid-Fire 3-Part Breakdown', category: 'Educational', summary: 'Deliver 3 ultra-tactical upgrades in under 60 seconds with zero fluff.', example: '3 offer upgrades that double perceived value without adding fulfillment hours.', hookGuide: 'Promise 3 specific wins with a clear constraint.', bodyGuide: 'Hit #1, #2, #3 briskly with concrete examples.', ctaGuide: 'Ask which of the 3 they will install first.', questions: ['What are the 3 sharpest tactics?'] },
    { id: 'behind-the-curtain', name: 'Behind-the-Curtain Live Rescue', category: 'Proof', summary: 'Walk viewers inside a real screen, client teardown, or live rescue.', example: 'Watch me strip a 20-step workflow down to 3 calm steps in real time.', hookGuide: 'Show the messy "before" artifact on screen immediately.', bodyGuide: 'Narrate each cut and why it improves reliability.', ctaGuide: 'Offer the finished template.', questions: ['What real artifact can you show?'] },
    { id: 'analogy-parable', name: 'The Unforgettable Parable', category: 'Story', summary: 'Explain a complex strategy using an everyday visual metaphor anyone instantly gets.', example: 'Adding AI to a messy process is like strapping a jet engine to a shopping cart.', hookGuide: 'Drop the vivid metaphor in line one.', bodyGuide: 'Map the metaphor directly onto their business bottleneck.', ctaGuide: 'Ask them to share or save.', questions: ['What everyday analogy makes this obvious?'] },
    { id: 'unpopular-truth', name: 'Unpopular Industry Truth', category: 'Polarity', summary: 'Say the quiet part out loud that buyers suspect but insiders avoid admitting.', example: 'Most agencies sell complexity because simplicity is harder to bill hourly.', hookGuide: 'Open with the blunt truth.', bodyGuide: 'Back it up with incentives and real proof.', ctaGuide: 'Invite a debate in comments.', questions: ['What truth is your niche afraid to say?'] },
    { id: 'step-by-step-blueprint', name: 'Zero-to-One Blueprint', category: 'Educational', summary: 'Map a complete beginner-friendly sequence from A to Z.', example: 'If I started from zero today with $0 and 2 hours/day, here is my exact 4-step stack.', hookGuide: 'Set the "starting from scratch" constraint.', bodyGuide: 'Walk step 1 through step 4 cleanly.', ctaGuide: 'Comment for the blueprint doc.', questions: ['What are the 4 non-negotiable steps?'] },
    { id: 'objection-destroyer', name: 'False-Belief Objection Destroyer', category: 'Conversion', summary: 'Pick the #1 objection keeping prospects from acting and dismantle it cleanly.', example: '"I do not have time to build systems" — that is exactly why you have no time.', hookGuide: 'Quote the buyer objection verbatim.', bodyGuide: 'Flip the logic with math and a mini case study.', ctaGuide: 'Link to next step.', questions: ['What exact excuse do buyers repeat?'] },
    { id: 'day-in-the-life', name: 'Operator Day-in-the-Life', category: 'Lifestyle', summary: 'Show real systems running in the background of an actual workday.', example: 'How I run 2 companies in 4 focused hours using 3 local workflows.', hookGuide: 'Anchor on the time/output contrast.', bodyGuide: 'Walk through 3 timestamped moments.', ctaGuide: 'Ask which workflow they want unpacked.', questions: ['What 3 real moments prove your lifestyle claim?'] },
    { id: 'tool-stack-teardown', name: 'Minimalist Stack Teardown', category: 'Educational', summary: 'Cut bloat by showing the exact 3 tools that replace 12 subscriptions.', example: 'Cancel 9 of your AI tools — these 3 handle 95% of real founder leverage.', hookGuide: 'Promise immediate savings and clarity.', bodyGuide: 'Show each tool and its exact job.', ctaGuide: 'Comment STACK for links.', questions: ['Which tools actually earn their keep?'] },
    { id: 'client-quote-riff', name: 'Client Question Riff', category: 'Authority', summary: 'Answer a real question from a client call, DM, or coaching session.', example: 'A 7-figure founder asked me yesterday: "Why does my team ignore our SOPs?"', hookGuide: 'Read the real question verbatim.', bodyGuide: 'Give your sharp 3-point operator answer.', ctaGuide: 'Invite viewers to drop their question below.', questions: ['What real question came up this week?'] },
    { id: 'red-flag-checklist', name: 'Red Flags vs. Green Flags', category: 'Educational', summary: 'Give buyers an instant filter for evaluating vendors, offers, or hires.', example: '3 red flags your offer will stall — and the 3 green flags of a 5x stack.', hookGuide: 'Frame the high-stakes filter.', bodyGuide: 'Alternate red flag → green flag.', ctaGuide: 'Save before your next launch.', questions: ['What signals separate winners from duds?'] },
    { id: 'math-breakdown', name: 'Napkin Math Reality Check', category: 'Authority', summary: 'Do simple, undeniable math on a whiteboard or screen to reframe value.', example: '10 saved hours a week at $250/hr is $130,000/year sitting on the table.', hookGuide: 'Start with a surprising dollar or hour figure.', bodyGuide: 'Walk line-by-line through the simple math.', ctaGuide: 'Offer the calculator or audit.', questions: ['What simple equation proves ROI?'] },
    { id: 'origin-turning-point', name: 'Origin Turning Point', category: 'Story', summary: 'Tell the defining personal chapter that forged your brand philosophy.', example: 'Three years ago I burned out working 70 hours until I deleted half my calendar.', hookGuide: 'Drop into the exact turning-point date/scene.', bodyGuide: 'Show the decision and the compounding aftermath.', ctaGuide: 'Follow for more operator notes.', questions: ['What moment shaped your core dogma?'] },
    { id: 'reverse-case-study', name: 'Reverse-Engineered Winner', category: 'Analysis', summary: 'Dissect why a standout campaign, hook, or offer crushed expectations.', example: 'Why this 42-second video pulled 18x average views with zero fancy editing.', hookGuide: 'Spotlight the outlier metric.', bodyGuide: 'Break down Hook, Story Arc, and Payoff.', ctaGuide: 'Try the template yourself.', questions: ['What made this example an outlier?'] },
    { id: 'timeline-evolution', name: 'Old Way vs. New Way', category: 'Positioning', summary: 'Contrast how the market operated 3 years ago versus what wins today.', example: '2022 was prompt tricks. Today is calm, repeatable business workflows.', hookGuide: 'Name the paradigm shift.', bodyGuide: 'Contrast 3 dimensions of Old vs. New.', ctaGuide: 'Upgrade your playbook.', questions: ['What shifted in your industry?'] },
    { id: 'micro-challenge', name: '48-Hour Action Challenge', category: 'Engagement', summary: 'Give viewers one tiny high-leverage move they can complete this week.', example: 'Try this 15-minute bottleneck audit before Monday — watch what surfaces.', hookGuide: 'Issue the concrete time-boxed challenge.', bodyGuide: 'Give 3 exact steps taking under 15 minutes.', ctaGuide: 'Comment DONE when you try it.', questions: ['What quick win creates immediate trust?'] },
    { id: 'secret-framework-reveal', name: 'Named Framework Reveal', category: 'Authority', summary: 'Introduce your proprietary 3–5 step named methodology.', example: 'Every high-margin workflow we build follows the S-I-M-P-L-E sequence.', hookGuide: 'Name the framework and its core outcome.', bodyGuide: 'Walk briskly through each letter/pillar.', ctaGuide: 'Save this framework.', questions: ['What are the pillars of your method?'] },
    { id: 'price-to-value-flip', name: 'Perceived Value Reframe', category: 'Conversion', summary: 'Show why top-tier modalities command premium pricing effortlessly.', example: 'Why two offers with the same information sell for $97 vs. $5,000.', hookGuide: 'Ask the pricing paradox question.', bodyGuide: 'Reveal the S/A/B/C Modality shift.', ctaGuide: 'Audit your offer stack.', questions: ['How can you elevate delivery modality?'] },
    { id: 'silent-killer', name: 'The Silent Profit Leak', category: 'Educational', summary: 'Expose a hidden operational leak quietly draining margin or attention.', example: 'Slow follow-up is silently burning 40% of the leads you already paid for.', hookGuide: 'Quantify the invisible leak.', bodyGuide: 'Show the exact 10-minute plug.', ctaGuide: 'Fix it today.', questions: ['Where is money quietly leaking?'] },
    { id: 'prediction-bet', name: 'Next-12-Months Prediction', category: 'Authority', summary: 'Stake a clear, bold prediction on where your market is heading.', example: 'In 12 months, generic content agencies will vanish — here is who replaces them.', hookGuide: 'Make the bold timestamped call.', bodyGuide: 'Give 3 evidence signals already visible.', ctaGuide: 'Tell me if you agree or disagree.', questions: ['What trend is inevitable?'] },
    { id: 'open-letter', name: 'Direct Note to One Buyer', category: 'Connection', summary: 'Speak intimately to a single avatar experiencing a specific late-night stressor.', example: 'If you are a founder staring at 14 half-finished automations tonight, read this.', hookGuide: 'Call out the exact avatar and moment.', bodyGuide: 'Validate the friction and hand them a calm first step.', ctaGuide: 'Send this to a founder who needs it.', questions: ['What is your buyer feeling at 10pm?'] },
    { id: 'ranked-tier-list', name: 'S-to-C Tier Ranking', category: 'Engagement', summary: 'Rank popular tactics, tools, or offer deliverables from S-Tier to C-Tier.', example: 'Ranking 8 offer deliverables from S-Tier leverage down to C-Tier commodity.', hookGuide: 'Announce the high-opinion tier ranking.', bodyGuide: 'Place each item fast with a 1-line reason.', ctaGuide: 'Debate my S-Tier pick in the comments.', questions: ['What 6–8 items belong in your tier list?'] },
    { id: 'live-script-rewrite', name: 'Bad Hook → Winning Hook Rewrite', category: 'Proof', summary: 'Take a weak generic line and rewrite it live into a magnetic version.', example: 'Never open with "Hey guys, today I want to talk about…" — say this instead.', hookGuide: 'Show the weak line crossed out.', bodyGuide: 'Rewrite it in 3 sharp variations explaining why.', ctaGuide: 'Drop your draft below for a rewrite.', questions: ['What weak before/after example shines?'] },
    { id: 'checklist-before-launch', name: 'Pre-Flight Checklist', category: 'Educational', summary: 'Share the exact 5-point gate you verify before shipping.', example: 'Do not launch your next offer until it passes these 5 pre-flight checks.', hookGuide: 'Frame as the non-negotiable launch gate.', bodyGuide: 'List the 5 checks in crisp order.', ctaGuide: 'Bookmark for your next launch.', questions: ['What 5 checks prevent failure?'] },
    { id: 'experiment-log', name: '30-Day Experiment Results', category: 'Proof', summary: 'Report honest findings from a real test you ran.', example: 'We tested 5 hook angles across 20 videos — here is the clear winner.', hookGuide: 'State the test parameters and surprise winner.', bodyGuide: 'Share what flopped, what spiked, and what you will keep.', ctaGuide: 'Follow for next month’s test.', questions: ['What did you test recently?'] },
    { id: 'underdog-proof', name: 'Small-Audience Big-ROI Proof', category: 'Conversion', summary: 'Prove you do not need massive vanity metrics to win big.', example: 'How an account with 4,000 followers outperformed a 200K channel in revenue.', hookGuide: 'Contrast tiny vanity count with big outcome.', bodyGuide: 'Reveal the conversion system underneath.', ctaGuide: 'Build depth over vanity.', questions: ['What high-leverage proof beats vanity metrics?'] },
    { id: 'faq-lightning', name: 'Rapid FAQ Lightning Round', category: 'Conversion', summary: 'Knock out the top 4 buyer questions in 45 seconds flat.', example: '4 questions every founder asks before installing an AI operating system.', hookGuide: 'Promise 4 honest answers in 45 seconds.', bodyGuide: 'Rapid Q&A with crisp conviction.', ctaGuide: 'DM or click if question #5 is yours.', questions: ['What 4 questions come up on every sales call?'] },
    { id: 'pattern-interrupt-prop', name: 'Visual Prop Demonstration', category: 'Story', summary: 'Use a physical object or whiteboard visual to lock attention in second one.', example: 'Hold up 3 sticky notes to represent the only 3 systems a 7-figure business needs.', hookGuide: 'Start with physical motion + visual prop.', bodyGuide: 'Tie each visual element to a key point.', ctaGuide: 'Simple one-line CTA.', questions: ['What physical prop makes this unforgettable?'] },
    { id: 'golden-rule-manifesto', name: 'Brand Dogma Manifesto', category: 'Polarity', summary: 'Declare the 3–5 non-negotiable operating laws your brand stands on.', example: '5 rules we refuse to break when building AI systems for founders.', hookGuide: 'Open with high-conviction manifesto tone.', bodyGuide: 'Deliver each rule as a crisp standalone punch.', ctaGuide: 'Follow if you build this way too.', questions: ['What are your 5 non-negotiable laws?'] },
    { id: 'two-minute-audit', name: '2-Minute Self-Audit', category: 'Engagement', summary: 'Guide the viewer to score themselves 0–5 while watching.', example: 'Give yourself 1 point for each of these 5 systems you already have running.', hookGuide: 'Invite them to keep score right now.', bodyGuide: 'Read 5 clear yes/no criteria.', ctaGuide: 'Drop your score /5 in the comments.', questions: ['What 5 criteria separate top operators?'] },
    { id: 'future-pacing-vision', name: '90-Day Future Pace', category: 'Conversion', summary: 'Paint a vivid, grounded picture of life 90 days after installing the system.', example: 'Picture 90 days from Monday: zero inbox fires, calm pipeline, 10 hours back.', hookGuide: 'Open with the concrete 90-day scene.', bodyGuide: 'Connect the scene back to 3 realistic weekly milestones.', ctaGuide: 'Take step one today.', questions: ['What does calm success look like in 90 days?'] },
  ];

  function getFormats() {
    if (Array.isArray(OL.STORYTELLING_FORMATS) && OL.STORYTELLING_FORMATS.length) {
      return OL.STORYTELLING_FORMATS.map((f, idx) => ({
        id: f.id || `fmt-${idx + 1}`,
        name: f.name || f.title || `Format ${idx + 1}`,
        category: f.category || 'Story',
        summary: f.summary || f.description || '',
        example: f.example || '',
        hookGuide: f.hookGuide || (f.structure && f.structure.hook) || 'Open with a sharp 0–3s pattern interrupt.',
        bodyGuide: f.bodyGuide || (f.structure && f.structure.body) || 'Deliver the core turn, proof, and takeaway briskly.',
        ctaGuide: f.ctaGuide || (f.structure && f.structure.cta) || 'Close with one clean, low-friction action.',
        questions: Array.isArray(f.questions) ? f.questions : (Array.isArray(f.guidedQuestions) ? f.guidedQuestions : ['What tension opens this story?', 'What proof anchors the takeaway?']),
      }));
    }
    return FALLBACK_STORYTELLING_FORMATS;
  }

  // ───────────────────────── SHARED HELPERS ─────────────────────────
  const esc = (s) => (typeof OL.esc === 'function' ? OL.esc(s == null ? '' : String(s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const relDate = (ts) => (typeof OL.relDate === 'function' ? OL.relDate(ts) : String(ts || '').slice(0, 10));
  const uid = (p) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  function cos() {
    return OL._cosHelpers || {};
  }

  function getBrainData() {
    if (cos().normalizeBrain) return cos().normalizeBrain();
    const b = (typeof OL.getBrain === 'function' ? OL.getBrain() : {}) || {};
    const ws = (typeof OL.activeWorkspace === 'function' ? OL.activeWorkspace() : { id: 'aisimple', name: 'Workspace' });
    return {
      ws, raw: b,
      personas: Array.isArray(b.personas) ? b.personas : (b.persona ? [b.persona] : []),
      avatars: Array.isArray(b.avatars) ? b.avatars : [],
      products: Array.isArray(b.products) ? b.products : [],
      offers: Array.isArray(b.offers) ? b.offers : [],
      memories: Array.isArray(b.memories) ? b.memories : [],
      assets: Array.isArray(b.assets) ? b.assets : (Array.isArray(b.attachedAssets) ? b.attachedAssets : []),
    };
  }

  function getToolsStore() {
    const b = (typeof OL.getBrain === 'function' ? OL.getBrain() : {}) || {};
    const t = b.tools && typeof b.tools === 'object' ? b.tools : {};
    return {
      presentations: Array.isArray(t.presentations) ? t.presentations.slice() : [],
      emails: Array.isArray(t.emails) ? t.emails.slice() : [],
      socials: Array.isArray(t.socials) ? t.socials.slice() : [],
      ads: Array.isArray(t.ads) ? t.ads.slice() : [],
      frameworks: Array.isArray(t.frameworks) ? t.frameworks.slice() : [],
    };
  }

  function saveToolsStore(patch) {
    const cur = getToolsStore();
    const next = { ...cur, ...patch };
    if (typeof OL.saveBrain === 'function') OL.saveBrain({ tools: next }, { silent: true });
  }

  function safeApi(path, payload) {
    if (cos().safeApi) return cos().safeApi(path, payload);
    if (typeof OL.api === 'function') return payload === undefined ? OL.api(path) : OL.api(path, payload);
    return fetch(path, payload === undefined ? { method: 'GET', headers: { Accept: 'application/json' } } : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          if (r.status === 504) {
            throw new Error('The request timed out before finishing. If your Local CLI Bridge is connected, check its Menu Bar icon or try again — long AI runs automatically continue in background polling.');
          }
          const msg = typeof OL.extractMessage === 'function'
            ? OL.extractMessage(d.message != null ? d.message : d.error, `HTTP ${r.status}`)
            : String((d && (typeof d.message === 'string' ? d.message : typeof d.error === 'string' ? d.error : d.error?.message)) || `HTTP ${r.status}`);
          throw new Error(msg);
        }
        return d;
      });
  }

  function renderMd(md) {
    if (cos().renderMarkdown) return cos().renderMarkdown(md);
    return `<div style="white-space:pre-wrap;line-height:1.6;">${esc(md)}</div>`;
  }

  function saveAsset(opts) {
    if (cos().saveToAssetLibrary) return cos().saveToAssetLibrary(opts);
    const nb = getBrainData();
    const item = { id: uid('asset'), title: opts.title || 'Tool Output', type: opts.type || 'Documents', origin: 'cos', content: opts.content || '', createdAt: new Date().toISOString().slice(0, 10) };
    const existing = Array.isArray(nb.attachedAssets) ? nb.attachedAssets : (Array.isArray(nb.assets) ? nb.assets : []);
    if (typeof OL.saveBrain === 'function') OL.saveBrain({ attachedAssets: [item, ...existing] });
    OL.toast(`Saved "${item.title}" to Asset Library`, 'success');
  }

  function syncZD(title, content, category) {
    if (cos().syncDocToZeroDrive) return cos().syncDocToZeroDrive(title, content, category);
    const nb = getBrainData();
    const slug = String(title || 'doc').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'doc';
    return safeApi('/api/zerodrive/save', { workspaceId: nb.ws.id, category: category || 'tools', filename: `${slug}.md`, content })
      .then((res) => OL.toast(res.syncedToCloud ? 'Synced to ZeroDrive cloud' : 'Saved to ZeroDrive local mirror', 'success'))
      .catch((e) => OL.toast(`ZeroDrive error: ${e.message}`, 'error'));
  }

  function brainPayload() {
    if (cos().buildAiBrainPayload) return cos().buildAiBrainPayload();
    const nb = getBrainData();
    return { workspace: nb.ws, persona: nb.personas[0] || {}, personas: nb.personas, avatars: nb.avatars, products: nb.products, offers: nb.offers, memories: nb.memories };
  }

  // Calls /api/ai/arsenal, with clean transparent fallback to /api/ai/chat if backend doesn't implement a newer toolType yet
  async function callArsenal(toolType, params, provider, fallbackPrompt) {
    try {
      return await safeApi('/api/ai/arsenal', {
        toolType,
        params,
        brain: brainPayload(),
        provider: provider || 'auto',
      });
    } catch (err) {
      if (fallbackPrompt && /unknown arsenal tool_type|404|not_found/i.test(String(err.message || ''))) {
        const res = await safeApi('/api/ai/chat', {
          messages: [{ role: 'user', content: fallbackPrompt }],
          brain: brainPayload(),
          mode: 'chief_of_staff',
          provider: provider || 'auto',
        });
        return { ok: true, engine: res.engine, fullMarkdown: res.reply, reply: res.reply, _viaChat: true };
      }
      throw err;
    }
  }

  function renderContextPickers(nb, sel) {
    const personas = nb.personas || [];
    const avatars = nb.avatars || [];
    const offers = nb.offers || [];
    return `
      <div class="tl-grid-3" style="margin-bottom:14px;">
        <div class="tl-field" style="margin:0;">
          <label>Founder Persona</label>
          <select id="ctx-persona" class="tl-select">
            ${personas.length ? personas.map((p) => `<option value="${esc(p.id)}" ${sel.personaId === p.id ? 'selected' : ''}>${esc(p.name || 'Founder')}</option>`).join('') : '<option value="">Default Workspace Voice</option>'}
          </select>
        </div>
        <div class="tl-field" style="margin:0;">
          <label>Customer Avatar</label>
          <select id="ctx-avatar" class="tl-select">
            ${avatars.length ? avatars.map((a) => `<option value="${esc(a.id)}" ${sel.avatarId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('') : '<option value="">General Target Buyer</option>'}
          </select>
        </div>
        <div class="tl-field" style="margin:0;">
          <label>Target Offer</label>
          <select id="ctx-offer" class="tl-select">
            ${offers.length ? offers.map((o) => `<option value="${esc(o.id)}" ${sel.offerId === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('') : '<option value="">Core Workspace Offer</option>'}
          </select>
        </div>
      </div>
    `;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 1: tools — Software & Tools Hub
  // ═══════════════════════════════════════════════════════════════════════
  function renderToolsHub(container) {
    ensureStyles();
    const nb = getBrainData();
    const store = getToolsStore();
    OL.setBreadcrumb([{ label: 'Software & Tools' }]);

    const cards = [
      {
        route: 'tools/presentations',
        badge: 'PR',
        bg: 'var(--yellow-soft, #fff2ba)',
        fg: '#7a5600',
        title: 'One-to-Many Presentations',
        desc: 'Build Signature Webinars & 4 proven VSL script frameworks stacked with your S/A/B/C Offer Modalities.',
        count: `${store.presentations.length} saved project${store.presentations.length === 1 ? '' : 's'}`,
      },
      {
        route: 'tools/emails',
        badge: 'EM',
        bg: 'var(--lavender, #f0e5ff)',
        fg: '#5b2d99',
        title: 'One-to-Many Emails',
        desc: 'Generate 5-Day Soap Opera Sequences, Daily Seinfeld Emails, Product Launches, and Broadcast Promos.',
        count: `${store.emails.length} saved sequence${store.emails.length === 1 ? '' : 's'}`,
      },
      {
        route: 'tools/socials',
        badge: 'SO',
        bg: 'var(--sage, #eaf3e3)',
        fg: '#21603d',
        title: 'One-to-Many Socials',
        desc: '36 Storytelling Formats, Reels Builder with Account Hooks, 36-Style Carousels, and 5-Platform Text Posts.',
        count: `${store.socials.length} saved asset${store.socials.length === 1 ? '' : 's'}`,
      },
      {
        route: 'tools/ads',
        badge: 'AD',
        bg: '#fce8f0',
        fg: '#b42362',
        title: 'One-to-Many Ads',
        desc: 'Structured 5-Step Ad Pipeline: Buyer Persona → Audience Research → 5-Style Hooks → Primary Text → Video Scripts.',
        count: `${store.ads.length} campaign${store.ads.length === 1 ? '' : 's'}`,
      },
      {
        route: 'tools/framework',
        badge: 'FW',
        bg: 'var(--cream, #f9f3e5)',
        fg: '#6b4e00',
        title: 'Framework Extractor',
        desc: 'Turn raw process notes, transcripts, or bullet points into a named, teachable step-by-step methodology.',
        count: `${store.frameworks.length} framework${store.frameworks.length === 1 ? '' : 's'}`,
      },
      {
        route: 'scripts',
        badge: 'VS',
        bg: '#1f1f1f',
        fg: '#ffc71d',
        title: '4-Step Video Script Builder',
        desc: 'Jump directly into the Video Studio Script Wizard to turn outlier hooks and breakdowns into ready-to-film scripts.',
        count: 'Video Studio',
      },
    ];

    container.innerHTML = `
      <div class="tl-page">
        <div class="tl-header">
          <div>
            <h1 class="tl-title">Software &amp; Tools</h1>
            <p class="tl-subtitle">Dedicated creation studios powered by <strong>${esc(nb.ws.name)}</strong>'s Founder Personas, Customer Avatars, and Offer Stack.</p>
          </div>
          <button type="button" class="tl-btn" id="tl-hub-brain">Manage Brain Context →</button>
        </div>

        <div class="tl-section-label">CREATE &amp; BROADCAST</div>
        <div class="tl-hub-grid">
          ${cards.map((c) => `
            <div class="tl-hub-card" data-tool-go="${esc(c.route)}">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                  <div class="tl-icon-badge" style="background:${c.bg};color:${c.fg};">${c.badge}</div>
                  <span class="tl-pill">${esc(c.count)}</span>
                </div>
                <div style="font-family:'Sora',sans-serif;font-size:17.5px;font-weight:500;letter-spacing:-0.02em;margin-bottom:8px;">${esc(c.title)}</div>
                <p style="font-size:13px;color:#5c585d;line-height:1.5;margin:0;">${esc(c.desc)}</p>
              </div>
              <div style="display:flex;justify-content:flex-end;">
                <span style="font-size:13px;font-weight:700;">Open →</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    container.querySelector('#tl-hub-brain').addEventListener('click', () => OL.navigate('brain'));
    container.querySelectorAll('[data-tool-go]').forEach((card) => {
      card.addEventListener('click', () => OL.navigate(card.getAttribute('data-tool-go')));
    });
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 2: tools/presentations — One-to-Many Presentations Builder
  // ═══════════════════════════════════════════════════════════════════════
  function renderPresentations(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'One-to-Many Presentations' },
    ]);

    const FORMATS = [
      'Signature Webinar',
      'Funny VSL Explainer',
      'Analogy VSL Explainer',
      'AGORA Style VSL',
      'Continuity VSL',
    ];

    const state = {
      activeId: null,
      generating: false,
      activeSectionIdx: -1, // -1 = all sections
    };

    const makeBlank = () => {
      const nb = getBrainData();
      return {
        id: uid('pres'),
        title: 'Untitled Presentation',
        format: FORMATS[0],
        personaId: (nb.personas[0] && nb.personas[0].id) || '',
        avatarId: (nb.avatars[0] && nb.avatars[0].id) || '',
        offerId: (nb.offers[0] && nb.offers[0].id) || '',
        topic: '',
        customInstructions: '',
        engine: 'auto',
        output: null,
        updatedAt: new Date().toISOString(),
      };
    };

    let current = getToolsStore().presentations[0] || makeBlank();
    state.activeId = current.id;

    const persist = (proj) => {
      const store = getToolsStore();
      proj.updatedAt = new Date().toISOString();
      const idx = store.presentations.findIndex((p) => p.id === proj.id);
      const list = store.presentations.slice();
      if (idx >= 0) list[idx] = proj;
      else list.unshift(proj);
      saveToolsStore({ presentations: list.slice(0, 40) });
    };

    const draw = () => {
      const nb = getBrainData();
      const store = getToolsStore();
      const out = current.output;
      const sections = (out && Array.isArray(out.sections)) ? out.sections : [];

      container.innerHTML = `
        <div class="tl-page">
          <div class="tl-header">
            <div>
              <h1 class="tl-title">One-to-Many Presentations</h1>
              <p class="tl-subtitle">Signature Webinars &amp; 4 VSL Script Frameworks stacked with your workspace Offer Modalities.</p>
            </div>
            <button type="button" class="tl-btn tl-btn--sm" id="pr-back">← All Tools</button>
          </div>

          <div class="tl-split">
            <aside class="tl-rail">
              <button type="button" class="tl-btn tl-btn--primary" style="width:100%;justify-content:center;" id="pr-new">+ New Project</button>
              <div class="tl-rail-list">
                ${store.presentations.length ? store.presentations.map((p) => `
                  <div class="tl-rail-item ${p.id === current.id ? 'is-active' : ''}" data-pr-pick="${esc(p.id)}">
                    <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      <div>${esc(p.title || 'Untitled')}</div>
                      <div style="font-size:11px;color:#787479;font-weight:500;">${esc(p.format)}</div>
                    </div>
                    <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" style="padding:2px 6px;color:#b42318;" data-pr-del="${esc(p.id)}">×</button>
                  </div>
                `).join('') : '<div style="font-size:12px;color:#787479;padding:12px 4px;">Saved presentations will appear here.</div>'}
              </div>
            </aside>

            <main style="display:flex;flex-direction:column;gap:18px;">
              <div class="tl-card">
                <div class="tl-grid-2" style="margin-bottom:14px;">
                  <div class="tl-field" style="margin:0;">
                    <label>Presentation Format</label>
                    <select id="pr-format" class="tl-select">
                      ${FORMATS.map((f) => `<option value="${esc(f)}" ${current.format === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="tl-field" style="margin:0;">
                    <label>AI Engine</label>
                    <select id="pr-engine" class="tl-select">
                      <option value="auto" ${current.engine === 'auto' ? 'selected' : ''}>Auto (24/7 Bridge → Cloud AI)</option>
                      <option value="claude" ${current.engine === 'claude' ? 'selected' : ''}>Claude</option>
                      <option value="codex" ${current.engine === 'codex' ? 'selected' : ''}>Codex CLI</option>
                    </select>
                  </div>
                </div>
                ${renderContextPickers(nb, current)}
                <div class="tl-field">
                  <label>Topic / Big Angle</label>
                  <input id="pr-topic" class="tl-input" value="${esc(current.topic || '')}" placeholder="e.g. How to install 3 calm AI workflows in 30 days without hiring engineers" />
                </div>
                <div class="tl-field">
                  <label>Custom Instructions (optional)</label>
                  <input id="pr-custom" class="tl-input" value="${esc(current.customInstructions || '')}" placeholder="Specific stories to weave in, length target, or offer urgency…" />
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="tl-btn tl-btn--primary" id="pr-gen" ${state.generating ? 'disabled' : ''}>
                    ${state.generating ? 'Generating Presentation…' : 'Generate Presentation'}
                  </button>
                </div>
              </div>

              ${out ? `
                <div class="tl-card">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
                    <div>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                        <span class="tl-pill tl-pill--warn">${esc(out.format || current.format)}</span>
                        ${out.estimatedDuration ? `<span class="tl-pill">${esc(out.estimatedDuration)}</span>` : ''}
                        ${out.engine ? `<span class="tl-pill tl-pill--lav">${esc(out.engine)}</span>` : ''}
                      </div>
                      <h2 style="font-family:'Sora',sans-serif;font-size:20px;margin:0;">${esc(out.title || current.title)}</h2>
                      ${out.bigPromise ? `<p style="font-size:13.5px;color:#555;margin:6px 0 0;"><strong>Big Promise:</strong> ${esc(out.bigPromise)}</p>` : ''}
                    </div>
                    <div style="display:flex;flex-wrap:wrap;gap:6px;">
                      <button type="button" class="tl-btn tl-btn--sm" id="pr-copy">Copy</button>
                      <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" id="pr-save-asset">Save to Asset Library</button>
                      <button type="button" class="tl-btn tl-btn--sm" id="pr-sync-zd">Sync to ZeroDrive</button>
                    </div>
                  </div>

                  ${sections.length ? `
                    <div class="tl-sec-pills">
                      <button type="button" class="tl-sec-pill ${state.activeSectionIdx === -1 ? 'is-active' : ''}" data-sec-idx="-1">Full Script</button>
                      ${sections.map((s, i) => `<button type="button" class="tl-sec-pill ${state.activeSectionIdx === i ? 'is-active' : ''}" data-sec-idx="${i}">${i + 1}. ${esc(s.name)}</button>`).join('')}
                      ${out.offerStack && (out.offerStack.items || []).length ? `<button type="button" class="tl-sec-pill ${state.activeSectionIdx === 999 ? 'is-active' : ''}" data-sec-idx="999">Offer Stack</button>` : ''}
                    </div>
                    ${state.activeSectionIdx === -1 ? `
                      <div style="display:flex;flex-direction:column;gap:14px;">
                        ${sections.map((s, i) => renderPresSection(s, i)).join('')}
                        ${renderPresOfferStack(out.offerStack)}
                        ${renderPresObjections(out.objectionHandlers)}
                      </div>
                    ` : state.activeSectionIdx === 999 ? `
                      ${renderPresOfferStack(out.offerStack)}
                      ${renderPresObjections(out.objectionHandlers)}
                    ` : renderPresSection(sections[state.activeSectionIdx], state.activeSectionIdx)}
                  ` : renderMd(out.fullMarkdown || '')}
                </div>
              ` : `
                <div class="tl-empty">
                  <div style="font-family:'Sora',sans-serif;font-size:16px;color:#1f1f1f;margin-bottom:6px;">Ready to script your presentation</div>
                  <p style="font-size:13px;margin:0;">Choose a format, select your Persona, Avatar, and Offer above, and click <strong>Generate Presentation</strong>.</p>
                </div>
              `}
            </main>
          </div>
        </div>
      `;

      const syncInputs = () => {
        current.format = container.querySelector('#pr-format').value;
        current.engine = container.querySelector('#pr-engine').value;
        current.personaId = container.querySelector('#ctx-persona').value;
        current.avatarId = container.querySelector('#ctx-avatar').value;
        current.offerId = container.querySelector('#ctx-offer').value;
        current.topic = container.querySelector('#pr-topic').value.trim();
        current.customInstructions = container.querySelector('#pr-custom').value.trim();
      };

      container.querySelector('#pr-back').addEventListener('click', () => OL.navigate('tools'));
      container.querySelector('#pr-new').addEventListener('click', () => {
        current = makeBlank();
        state.activeId = current.id;
        state.activeSectionIdx = -1;
        draw();
      });

      container.querySelectorAll('[data-pr-pick]').forEach((item) => {
        item.addEventListener('click', (e) => {
          if (e.target.closest('[data-pr-del]')) return;
          const found = getToolsStore().presentations.find((p) => p.id === item.getAttribute('data-pr-pick'));
          if (found) { current = JSON.parse(JSON.stringify(found)); state.activeSectionIdx = -1; draw(); }
        });
      });
      container.querySelectorAll('[data-pr-del]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = b.getAttribute('data-pr-del');
          const list = getToolsStore().presentations.filter((p) => p.id !== id);
          saveToolsStore({ presentations: list });
          if (current.id === id) current = list[0] || makeBlank();
          draw();
        });
      });

      container.querySelector('#pr-gen').addEventListener('click', async () => {
        syncInputs();
        state.generating = true;
        draw();
        try {
          const res = await callArsenal('presentation', {
            format: current.format,
            personaId: current.personaId,
            avatarId: current.avatarId,
            offerId: current.offerId,
            topic: current.topic,
            customInstructions: current.customInstructions,
          }, current.engine);
          current.output = res;
          current.title = res.title || current.topic || current.format;
          state.activeSectionIdx = -1;
          persist(current);
          OL.toast('Presentation generated', 'success');
        } catch (err) {
          OL.toast(`Generation failed: ${err.message}`, 'error');
        } finally {
          state.generating = false;
          draw();
        }
      });

      container.querySelectorAll('[data-sec-idx]').forEach((b) => {
        b.addEventListener('click', () => { syncInputs(); state.activeSectionIdx = Number(b.getAttribute('data-sec-idx')); draw(); });
      });

      if (out) {
        const md = out.fullMarkdown || JSON.stringify(out, null, 2);
        const cp = container.querySelector('#pr-copy');
        if (cp) cp.addEventListener('click', () => OL.copyText(md, 'Presentation script copied'));
        const sa = container.querySelector('#pr-save-asset');
        if (sa) sa.addEventListener('click', () => saveAsset({ title: out.title || current.title, type: 'Presentations', origin: 'cos', content: md }));
        const zd = container.querySelector('#pr-sync-zd');
        if (zd) zd.addEventListener('click', () => syncZD(out.title || current.title, md, 'presentations'));
      }
    };

    draw();
  }

  function renderPresSection(sec, idx) {
    if (!sec) return '';
    return `
      <div class="tl-card tl-card--soft" style="padding:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-family:'Sora',sans-serif;font-size:15px;">${idx + 1}. ${esc(sec.name)}</strong>
          ${sec.duration ? `<span class="tl-pill">${esc(sec.duration)}</span>` : ''}
        </div>
        ${sec.falseBeliefBroken ? `<div style="font-size:12px;color:#856000;font-weight:700;margin-bottom:4px;">False Belief Broken: ${esc(sec.falseBeliefBroken)}</div>` : ''}
        ${sec.slideVisual ? `<div style="font-size:12px;color:#5b2d99;margin-bottom:8px;"><strong>Slide Visual:</strong> ${esc(sec.slideVisual)}</div>` : ''}
        <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${esc(sec.script || '')}</div>
      </div>
    `;
  }

  function renderPresOfferStack(stack) {
    if (!stack || (!stack.transitionScript && !(stack.items || []).length)) return '';
    return `
      <div class="tl-card" style="background:var(--yellow-tint,#fff8da);border-color:rgba(255,199,29,0.6);">
        <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 8px;">Offer Stack</h3>
        ${stack.transitionScript ? `<p style="font-size:13px;line-height:1.5;margin:0 0 12px;">${esc(stack.transitionScript)}</p>` : ''}
        ${(stack.items || []).map((it) => `
          <div style="display:flex;justify-content:space-between;gap:10px;padding:8px 10px;background:#fff;border-radius:8px;margin-bottom:6px;font-size:13px;">
            <div>
              <span class="tl-pill tl-pill--dark" style="margin-right:6px;">${esc(it.modalityTier || 'A-Tier')}</span>
              <strong>${esc(it.name)}</strong>
              ${it.benefit ? `<div style="font-size:12px;color:#555;margin-top:3px;">${esc(it.benefit)}</div>` : ''}
            </div>
            <strong>${esc(it.perceivedValue || '')}</strong>
          </div>
        `).join('')}
        <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px;font-size:13px;">
          ${stack.totalPerceivedValue ? `<span><strong>Total Value:</strong> ${esc(stack.totalPerceivedValue)}</span>` : ''}
          ${stack.offerPrice ? `<span><strong>Offer Price:</strong> ${esc(stack.offerPrice)}</span>` : ''}
          ${stack.guarantee ? `<span><strong>Guarantee:</strong> ${esc(stack.guarantee)}</span>` : ''}
        </div>
        ${stack.cta ? `<div style="margin-top:8px;font-size:13px;"><strong>CTA:</strong> ${esc(stack.cta)}</div>` : ''}
      </div>
    `;
  }

  function renderPresObjections(objs) {
    if (!Array.isArray(objs) || !objs.length) return '';
    return `
      <div class="tl-card">
        <h3 style="font-family:'Sora',sans-serif;font-size:15.5px;margin:0 0 10px;">Q&amp;A Objection Handlers</h3>
        ${objs.map((o) => `
          <div style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid rgba(31,31,31,0.08);">
            <div style="font-weight:700;font-size:13.5px;margin-bottom:3px;">"${esc(o.objection)}"</div>
            <div style="font-size:13px;color:#4a464b;line-height:1.5;">${esc(o.reframe)}</div>
          </div>
        `).join('')}
      </div>
    `;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 3: tools/emails — One-to-Many Emails Builder
  // ═══════════════════════════════════════════════════════════════════════
  function renderEmails(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'One-to-Many Emails' },
    ]);

    const FRAMEWORKS = [
      'Soap Opera Sequence (5-Day)',
      'Daily Seinfeld Emails',
      'Product Launch Sequence',
      'Broadcast Promo',
    ];
    const FOLDERS = ['All', 'Sequences', 'Broadcasts', 'Launches'];

    const state = { folder: 'All', generating: false };

    const makeBlank = () => {
      const nb = getBrainData();
      return {
        id: uid('em'),
        title: 'Untitled Email Sequence',
        folder: 'Sequences',
        format: FRAMEWORKS[0],
        personaId: (nb.personas[0] && nb.personas[0].id) || '',
        avatarId: (nb.avatars[0] && nb.avatars[0].id) || '',
        offerId: (nb.offers[0] && nb.offers[0].id) || '',
        topic: '',
        engine: 'auto',
        output: null,
        updatedAt: new Date().toISOString(),
      };
    };

    let current = getToolsStore().emails[0] || makeBlank();

    const persist = (seq) => {
      const store = getToolsStore();
      seq.updatedAt = new Date().toISOString();
      const idx = store.emails.findIndex((x) => x.id === seq.id);
      const list = store.emails.slice();
      if (idx >= 0) list[idx] = seq;
      else list.unshift(seq);
      saveToolsStore({ emails: list.slice(0, 40) });
    };

    const draw = () => {
      const nb = getBrainData();
      const store = getToolsStore();
      const visibleList = store.emails.filter((e) => state.folder === 'All' || (e.folder || 'Sequences') === state.folder);
      const out = current.output;
      const emails = (out && Array.isArray(out.emails)) ? out.emails : [];

      container.innerHTML = `
        <div class="tl-page">
          <div class="tl-header">
            <div>
              <h1 class="tl-title">One-to-Many Emails</h1>
              <p class="tl-subtitle">Soap Opera Sequences, Daily Story Emails, Product Launches, and Broadcast Promos in your Founder Voice.</p>
            </div>
            <button type="button" class="tl-btn tl-btn--sm" id="em-back">← All Tools</button>
          </div>

          <div class="tl-split">
            <aside class="tl-rail">
              <button type="button" class="tl-btn tl-btn--primary" style="width:100%;justify-content:center;margin-bottom:10px;" id="em-new">+ New Sequence</button>
              <select id="em-folder-filter" class="tl-select" style="font-size:12px;padding:6px 8px;">
                ${FOLDERS.map((f) => `<option value="${f}" ${state.folder === f ? 'selected' : ''}>Folder: ${f}</option>`).join('')}
              </select>
              <div class="tl-rail-list">
                ${visibleList.length ? visibleList.map((seq) => `
                  <div class="tl-rail-item ${seq.id === current.id ? 'is-active' : ''}" data-em-pick="${esc(seq.id)}">
                    <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      <div>${esc(seq.title || 'Untitled')}</div>
                      <div style="font-size:11px;color:#787479;font-weight:500;">${esc(seq.folder || 'Sequences')} · ${esc(seq.format)}</div>
                    </div>
                    <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" style="padding:2px 6px;color:#b42318;" data-em-del="${esc(seq.id)}">×</button>
                  </div>
                `).join('') : '<div style="font-size:12px;color:#787479;padding:12px 4px;">No saved email sequences in this folder.</div>'}
              </div>
            </aside>

            <main style="display:flex;flex-direction:column;gap:18px;">
              <div class="tl-card">
                <div class="tl-grid-2" style="margin-bottom:14px;">
                  <div class="tl-field" style="margin:0;">
                    <label>Sequence Framework</label>
                    <select id="em-format" class="tl-select">
                      ${FRAMEWORKS.map((f) => `<option value="${esc(f)}" ${current.format === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="tl-field" style="margin:0;">
                    <label>Folder</label>
                    <select id="em-folder" class="tl-select">
                      ${FOLDERS.filter((f) => f !== 'All').map((f) => `<option value="${f}" ${current.folder === f ? 'selected' : ''}>${f}</option>`).join('')}
                    </select>
                  </div>
                </div>
                ${renderContextPickers(nb, current)}
                <div class="tl-field">
                  <label>Topic / Offer Hook</label>
                  <input id="em-topic" class="tl-input" value="${esc(current.topic || '')}" placeholder="e.g. The 2-hour launch rescue that led to our core accelerator" />
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="tl-btn tl-btn--primary" id="em-gen" ${state.generating ? 'disabled' : ''}>
                    ${state.generating ? 'Writing Sequence…' : 'Generate Sequence'}
                  </button>
                </div>
              </div>

              ${out ? `
                <div style="display:flex;flex-direction:column;gap:14px;">
                  <div class="tl-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:14px 18px;">
                    <div>
                      <strong style="font-family:'Sora',sans-serif;font-size:17px;">${esc(out.title || current.title)}</strong>
                      <span class="tl-pill tl-pill--lav" style="margin-left:8px;">${emails.length || 1} email${(emails.length || 1) === 1 ? '' : 's'}</span>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="tl-btn tl-btn--sm" id="em-save-edits">Save Edits</button>
                      <button type="button" class="tl-btn tl-btn--sm" id="em-copy">Copy All</button>
                      <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" id="em-save-asset">Save to Asset Library</button>
                    </div>
                  </div>
                  ${emails.length ? emails.map((e, i) => `
                    <div class="tl-card">
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                        <span class="tl-pill tl-pill--dark">${esc(e.day || `Email ${i + 1}`)}</span>
                        <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" data-copy-one="${i}">Copy Email</button>
                      </div>
                      ${(e.subjectLines || []).length ? `
                        <div style="margin-bottom:10px;">
                          <div style="font-size:11.5px;font-weight:700;color:#686469;margin-bottom:4px;">Subject Line Options</div>
                          <div style="display:flex;flex-wrap:wrap;gap:6px;">
                            ${e.subjectLines.map((sub) => `<button type="button" class="tl-btn tl-btn--sm" style="font-size:12px;" data-copy-sub="${esc(sub)}">${esc(sub)}</button>`).join('')}
                          </div>
                        </div>
                      ` : ''}
                      ${e.previewText ? `<div style="font-size:12px;color:#686469;margin-bottom:8px;"><strong>Preview:</strong> ${esc(e.previewText)}</div>` : ''}
                      <textarea class="tl-textarea" data-em-body="${i}" style="min-height:170px;">${esc(e.body || '')}</textarea>
                      ${e.psCta ? `<div style="margin-top:8px;font-size:13px;background:#f7f6f1;padding:8px 10px;border-radius:8px;"><strong>P.S.</strong> ${esc(e.psCta)}</div>` : ''}
                    </div>
                  `).join('') : `<div class="tl-card">${renderMd(out.fullMarkdown || out.body || '')}</div>`}
                </div>
              ` : `<div class="tl-empty"><div style="font-family:'Sora',sans-serif;font-size:16px;color:#1f1f1f;margin-bottom:6px;">No email draft generated yet</div><p style="font-size:13px;margin:0;">Pick a framework above and click <strong>Generate Sequence</strong>.</p></div>`}
            </main>
          </div>
        </div>
      `;

      const syncInputs = () => {
        current.format = container.querySelector('#em-format').value;
        current.folder = container.querySelector('#em-folder').value;
        current.personaId = container.querySelector('#ctx-persona').value;
        current.avatarId = container.querySelector('#ctx-avatar').value;
        current.offerId = container.querySelector('#ctx-offer').value;
        current.topic = container.querySelector('#em-topic').value.trim();
      };

      const collectMarkdown = () => {
        if (!current.output) return '';
        if (Array.isArray(current.output.emails) && current.output.emails.length) {
          return current.output.emails.map((e, i) => `## ${e.day || `Email ${i + 1}`}\n**Subjects:** ${(e.subjectLines || []).join(' | ')}\n**Preview:** ${e.previewText || ''}\n\n${e.body || ''}\n\n**P.S.** ${e.psCta || ''}`).join('\n\n---\n\n');
        }
        return current.output.fullMarkdown || current.output.body || '';
      };

      container.querySelector('#em-back').addEventListener('click', () => OL.navigate('tools'));
      container.querySelector('#em-new').addEventListener('click', () => { current = makeBlank(); draw(); });
      container.querySelector('#em-folder-filter').addEventListener('change', (e) => { state.folder = e.target.value; draw(); });

      container.querySelectorAll('[data-em-pick]').forEach((item) => {
        item.addEventListener('click', (e) => {
          if (e.target.closest('[data-em-del]')) return;
          const found = getToolsStore().emails.find((x) => x.id === item.getAttribute('data-em-pick'));
          if (found) { current = JSON.parse(JSON.stringify(found)); draw(); }
        });
      });
      container.querySelectorAll('[data-em-del]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = b.getAttribute('data-em-del');
          const list = getToolsStore().emails.filter((x) => x.id !== id);
          saveToolsStore({ emails: list });
          if (current.id === id) current = list[0] || makeBlank();
          draw();
        });
      });

      container.querySelector('#em-gen').addEventListener('click', async () => {
        syncInputs();
        state.generating = true;
        draw();
        try {
          const res = await callArsenal('email', {
            format: current.format,
            personaId: current.personaId,
            avatarId: current.avatarId,
            offerId: current.offerId,
            topic: current.topic,
          }, 'auto');
          current.output = res;
          current.title = res.title || current.topic || current.format;
          persist(current);
          OL.toast('Email sequence generated', 'success');
        } catch (err) {
          OL.toast(`Generation failed: ${err.message}`, 'error');
        } finally {
          state.generating = false;
          draw();
        }
      });

      const syncEditedBodies = () => {
        if (!current.output || !Array.isArray(current.output.emails)) return;
        container.querySelectorAll('[data-em-body]').forEach((ta) => {
          const idx = Number(ta.getAttribute('data-em-body'));
          if (current.output.emails[idx]) current.output.emails[idx].body = ta.value;
        });
      };

      const saveEdits = container.querySelector('#em-save-edits');
      if (saveEdits) saveEdits.addEventListener('click', () => { syncEditedBodies(); persist(current); OL.toast('Email edits saved', 'success'); });
      const copyAll = container.querySelector('#em-copy');
      if (copyAll) copyAll.addEventListener('click', () => { syncEditedBodies(); OL.copyText(collectMarkdown(), 'Sequence copied'); });
      const saveAs = container.querySelector('#em-save-asset');
      if (saveAs) saveAs.addEventListener('click', () => { syncEditedBodies(); saveAsset({ title: current.title, type: 'Emails', origin: 'cos', content: collectMarkdown() }); });

      container.querySelectorAll('[data-copy-sub]').forEach((b) => {
        b.addEventListener('click', () => OL.copyText(b.getAttribute('data-copy-sub'), 'Subject copied'));
      });
      container.querySelectorAll('[data-copy-one]').forEach((b) => {
        b.addEventListener('click', () => {
          syncEditedBodies();
          const e = current.output && current.output.emails && current.output.emails[Number(b.getAttribute('data-copy-one'))];
          if (e) OL.copyText(`Subject: ${(e.subjectLines || [])[0] || ''}\n\n${e.body || ''}\n\nP.S. ${e.psCta || ''}`, 'Email copied');
        });
      });
    };

    draw();
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 4: tools/socials & tools/socials/format/:fid — One-to-Many Socials
  // ═══════════════════════════════════════════════════════════════════════
  function renderSocials(container, params) {
    ensureStyles();
    const p = params || {};
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'One-to-Many Socials' },
    ]);

    const nb0 = getBrainData();
    const formats = getFormats();
    const state = {
      sub: p.sub || 'formats',
      fmtSearch: '',
      fmtCat: 'ALL',
      personaId: (nb0.personas[0] && nb0.personas[0].id) || '',
      voiceId: '',
      avatarId: (nb0.avatars[0] && nb0.avatars[0].id) || '',
      formatName: p.formatName || formats[0].name,
      duration: '45s',
      pickedHook: '',
      topic: '',
      slideCount: '7',
      visualStyle: CAROUSEL_VISUAL_STYLES[0],
      generating: false,
      reelOut: null,
      carouselOut: null,
      textOut: null,
    };

    const draw = () => {
      const nb = getBrainData();
      const store = getToolsStore();
      const selPersona = nb.personas.find((x) => x.id === state.personaId) || nb.personas[0] || null;
      const voices = (selPersona && selPersona.voices) || [];
      const accountHooks = (selPersona && selPersona.accountHooks) || [];
      const categories = ['ALL', ...Array.from(new Set(formats.map((f) => f.category)))];

      let bodyHtml = '';

      if (state.sub === 'formats') {
        const filtered = formats.filter((f) => {
          if (state.fmtCat !== 'ALL' && f.category !== state.fmtCat) return false;
          if (state.fmtSearch.trim()) {
            const hay = `${f.name} ${f.category} ${f.summary} ${f.example}`.toLowerCase();
            if (!hay.includes(state.fmtSearch.trim().toLowerCase())) return false;
          }
          return true;
        });

        bodyHtml = `
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:16px;">
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${categories.map((c) => `<button type="button" class="tl-sec-pill ${state.fmtCat === c ? 'is-active' : ''}" data-fcat="${esc(c)}">${c === 'ALL' ? `All (${formats.length})` : esc(c)}</button>`).join('')}
            </div>
            <input type="search" id="so-fsearch" class="tl-input" style="width:230px;" placeholder="Search 36 formats…" value="${esc(state.fmtSearch)}" />
          </div>
          <div class="tl-grid-3">
            ${filtered.map((f) => `
              <div class="tl-format-card" data-open-fmt="${esc(f.id)}">
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;">
                    <strong style="font-family:'Sora',sans-serif;font-size:15px;">${esc(f.name)}</strong>
                    <span class="tl-pill tl-pill--lav">${esc(f.category)}</span>
                  </div>
                  <p style="font-size:12.5px;color:#5c585d;line-height:1.45;margin:0;">${esc(f.summary)}</p>
                </div>
                <div style="font-size:12px;font-weight:700;padding-top:6px;">Inspect structure →</div>
              </div>
            `).join('')}
          </div>
        `;
      } else if (state.sub === 'reels') {
        bodyHtml = `
          <div class="tl-card" style="margin-bottom:18px;">
            <div class="tl-grid-3" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Founder Persona</label>
                <select id="rl-persona" class="tl-select">
                  ${nb.personas.length ? nb.personas.map((x) => `<option value="${esc(x.id)}" ${state.personaId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Voice</label>
                <select id="rl-voice" class="tl-select">
                  <option value="">Default Persona Voice</option>
                  ${voices.map((v) => `<option value="${esc(v.id)}" ${state.voiceId === v.id ? 'selected' : ''}>${esc(v.name)} (${esc(v.type)})</option>`).join('')}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Customer Avatar</label>
                <select id="rl-avatar" class="tl-select">
                  ${nb.avatars.length ? nb.avatars.map((a) => `<option value="${esc(a.id)}" ${state.avatarId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
            </div>

            <div class="tl-grid-3" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Storytelling Format (36)</label>
                <select id="rl-format" class="tl-select">
                  ${formats.map((f) => `<option value="${esc(f.name)}" ${state.formatName === f.name ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Target Duration</label>
                <select id="rl-dur" class="tl-select">
                  ${['30s', '45s', '60s', '90s'].map((d) => `<option value="${d}" ${state.duration === d ? 'selected' : ''}>${d}</option>`).join('')}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Pick from Your Account Hooks (optional)</label>
                <select id="rl-hook" class="tl-select">
                  <option value="">Generate fresh brand hook</option>
                  ${accountHooks.map((h) => `<option value="${esc(h.text)}" ${state.pickedHook === h.text ? 'selected' : ''}>[${esc(h.angle)}] ${esc(h.text.slice(0, 65))}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="tl-field">
              <label>Reel Topic / Core Insight</label>
              <input id="rl-topic" class="tl-input" value="${esc(state.topic)}" placeholder="e.g. Why adding AI to a messy process multiplies chaos" />
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="tl-btn tl-btn--primary" id="rl-gen" ${state.generating ? 'disabled' : ''}>${state.generating ? 'Scripting Reel…' : 'Generate Reel Script'}</button>
            </div>
          </div>

          ${state.reelOut ? renderReelOutput(state.reelOut) : '<div class="tl-empty"><p style="margin:0;">Configure your Reel above and click <strong>Generate Reel Script</strong> for a structured HOOK / BODY / CTA.</p></div>'}
        `;
      } else if (state.sub === 'carousel') {
        bodyHtml = `
          <div class="tl-card" style="margin-bottom:18px;">
            <div class="tl-grid-3" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Founder Persona</label>
                <select id="cr-persona" class="tl-select">
                  ${nb.personas.length ? nb.personas.map((x) => `<option value="${esc(x.id)}" ${state.personaId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Customer Avatar</label>
                <select id="cr-avatar" class="tl-select">
                  ${nb.avatars.length ? nb.avatars.map((a) => `<option value="${esc(a.id)}" ${state.avatarId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Storytelling Format</label>
                <select id="cr-format" class="tl-select">
                  ${formats.map((f) => `<option value="${esc(f.name)}" ${state.formatName === f.name ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="tl-grid-2" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Slide Count</label>
                <select id="cr-slides" class="tl-select">
                  ${['3', '5', '7', '10'].map((n) => `<option value="${n}" ${state.slideCount === n ? 'selected' : ''}>${n} Slides</option>`).join('')}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Visual Style (${CAROUSEL_VISUAL_STYLES.length} Styles)</label>
                <select id="cr-style" class="tl-select">
                  ${CAROUSEL_VISUAL_STYLES.map((st) => `<option value="${esc(st)}" ${state.visualStyle === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="tl-field">
              <label>Carousel Topic</label>
              <input id="cr-topic" class="tl-input" value="${esc(state.topic)}" placeholder="e.g. The S/A/B/C Offer Modalities Cheat Sheet" />
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="tl-btn tl-btn--primary" id="cr-gen" ${state.generating ? 'disabled' : ''}>${state.generating ? 'Designing Slides…' : 'Generate Carousel Storyboard'}</button>
            </div>
          </div>

          ${state.carouselOut ? renderCarouselOutput(state.carouselOut, state.visualStyle) : '<div class="tl-empty"><p style="margin:0;">Pick a Slide Count &amp; Visual Style above to generate a slide-by-slide storyboard + caption.</p></div>'}
        `;
      } else if (state.sub === 'text') {
        bodyHtml = `
          <div class="tl-card" style="margin-bottom:18px;">
            <div class="tl-grid-2" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Founder Persona</label>
                <select id="tx-persona" class="tl-select">
                  ${nb.personas.length ? nb.personas.map((x) => `<option value="${esc(x.id)}" ${state.personaId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Customer Avatar</label>
                <select id="tx-avatar" class="tl-select">
                  ${nb.avatars.length ? nb.avatars.map((a) => `<option value="${esc(a.id)}" ${state.avatarId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('') : '<option value="">Default</option>'}
                </select>
              </div>
            </div>
            <div class="tl-field">
              <label>Topic / Takeaway to Broadcast Across All 5 Platforms</label>
              <textarea id="tx-topic" class="tl-textarea" style="min-height:74px;" placeholder="Share your idea, story beat, or contrarian observation…">${esc(state.topic)}</textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="tl-btn tl-btn--primary" id="tx-gen" ${state.generating ? 'disabled' : ''}>${state.generating ? 'Writing 5 Platforms…' : 'Generate 5 Platform-Native Posts'}</button>
            </div>
          </div>

          ${state.textOut ? renderTextPostsOutput(state.textOut) : '<div class="tl-empty"><p style="margin:0;">Generates tailored native posts for <strong>Instagram, Facebook, LinkedIn, X, and Threads</strong> simultaneously.</p></div>'}
        `;
      } else if (state.sub === 'saved') {
        bodyHtml = store.socials.length ? `
          <div class="tl-grid-2">
            ${store.socials.map((item) => `
              <div class="tl-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                    <span class="tl-pill tl-pill--warn">${esc(item.kind || 'Social')}</span>
                    <span style="font-size:11.5px;color:#787479;">${esc(relDate(item.createdAt))}</span>
                  </div>
                  <div style="font-family:'Sora',sans-serif;font-size:15.5px;font-weight:500;margin-bottom:6px;">${esc(item.title)}</div>
                  <div style="font-size:12.5px;color:#555;white-space:pre-wrap;max-height:130px;overflow:hidden;">${esc((item.markdown || '').slice(0, 260))}</div>
                </div>
                <div style="display:flex;justify-content:flex-end;gap:6px;padding-top:8px;border-top:1px solid rgba(31,31,31,0.08);">
                  <button type="button" class="tl-btn tl-btn--sm" data-sv-copy="${esc(item.id)}">Copy</button>
                  <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" data-sv-asset="${esc(item.id)}">Save to Assets</button>
                  <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" style="color:#b42318;" data-sv-del="${esc(item.id)}">Delete</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : '<div class="tl-empty"><p style="margin:0;">Generated Reels, Carousels, and Text Posts are saved here automatically.</p></div>';
      }

      container.innerHTML = `
        <div class="tl-page">
          <div class="tl-header">
            <div>
              <h1 class="tl-title">One-to-Many Socials</h1>
              <p class="tl-subtitle">36 Storytelling Formats, Reels Builder, 36-Style Carousels, and 5-Platform Text Posts.</p>
            </div>
            <button type="button" class="tl-btn tl-btn--sm" id="so-back">← All Tools</button>
          </div>

          <div class="tl-subnav">
            <button type="button" class="${state.sub === 'formats' ? 'is-active' : ''}" data-sosub="formats">Storytelling Formats (${formats.length})</button>
            <button type="button" class="${state.sub === 'reels' ? 'is-active' : ''}" data-sosub="reels">Reels Builder</button>
            <button type="button" class="${state.sub === 'carousel' ? 'is-active' : ''}" data-sosub="carousel">Carousel Builder</button>
            <button type="button" class="${state.sub === 'text' ? 'is-active' : ''}" data-sosub="text">Text Posts (5 Platforms)</button>
            <button type="button" class="${state.sub === 'saved' ? 'is-active' : ''}" data-sosub="saved">Saved Socials (${store.socials.length})</button>
          </div>

          ${bodyHtml}
        </div>
      `;

      container.querySelector('#so-back').addEventListener('click', () => OL.navigate('tools'));
      container.querySelectorAll('[data-sosub]').forEach((b) => {
        b.addEventListener('click', () => { state.sub = b.getAttribute('data-sosub'); draw(); });
      });

      // Formats sub-tab
      container.querySelectorAll('[data-fcat]').forEach((b) => {
        b.addEventListener('click', () => { state.fmtCat = b.getAttribute('data-fcat'); draw(); });
      });
      const fs = container.querySelector('#so-fsearch');
      if (fs) fs.addEventListener('input', () => {
        const selStart = fs.selectionStart;
        const selEnd = fs.selectionEnd;
        state.fmtSearch = fs.value;
        draw();
        const nextFs = container.querySelector('#so-fsearch');
        if (nextFs) {
          nextFs.focus();
          try { nextFs.setSelectionRange(selStart, selEnd); } catch (_) {}
        }
      });
      container.querySelectorAll('[data-open-fmt]').forEach((c) => {
        c.addEventListener('click', () => OL.navigate(`tools/socials/format/${c.getAttribute('data-open-fmt')}`));
      });

      // Reels sub-tab
      const rlPersona = container.querySelector('#rl-persona');
      if (rlPersona) rlPersona.addEventListener('change', () => {
        const avEl = container.querySelector('#rl-avatar');
        const fmtEl = container.querySelector('#rl-format');
        const durEl = container.querySelector('#rl-dur');
        const hkEl = container.querySelector('#rl-hook');
        const topEl = container.querySelector('#rl-topic');
        if (avEl) state.avatarId = avEl.value;
        if (fmtEl) state.formatName = fmtEl.value;
        if (durEl) state.duration = durEl.value;
        if (hkEl) state.pickedHook = hkEl.value;
        if (topEl) state.topic = topEl.value;
        state.personaId = rlPersona.value;
        state.voiceId = '';
        draw();
      });
      const rlGen = container.querySelector('#rl-gen');
      if (rlGen) {
        rlGen.addEventListener('click', async () => {
          state.personaId = container.querySelector('#rl-persona').value;
          state.voiceId = container.querySelector('#rl-voice').value;
          state.avatarId = container.querySelector('#rl-avatar').value;
          state.formatName = container.querySelector('#rl-format').value;
          state.duration = container.querySelector('#rl-dur').value;
          state.pickedHook = container.querySelector('#rl-hook').value;
          state.topic = container.querySelector('#rl-topic').value.trim();
          state.generating = true;
          draw();
          try {
            const voiceObj = voices.find((v) => v.id === state.voiceId);
            const custom = [
              `Target duration: ${state.duration}.`,
              state.pickedHook ? `Open directly with this exact brand Account Hook: "${state.pickedHook}"` : '',
              voiceObj && voiceObj.styleSheet ? `Follow Voice "${voiceObj.name}" style sheet: ${voiceObj.styleSheet.slice(0, 500)}` : '',
            ].filter(Boolean).join(' ');
            const res = await callArsenal('social', {
              subType: 'reel',
              platform: `Instagram Reel (${state.duration})`,
              storytellingFormat: state.formatName,
              personaId: state.personaId,
              avatarId: state.avatarId,
              topic: state.topic || state.formatName,
              customInstructions: custom,
            }, 'auto');
            state.reelOut = res;
            const st = getToolsStore();
            saveToolsStore({ socials: [{ id: uid('soc'), kind: 'Reel', title: res.title || state.topic || 'Reel Script', markdown: res.fullMarkdown || res.fullScript || '', createdAt: new Date().toISOString() }, ...st.socials].slice(0, 50) });
            OL.toast('Reel script generated', 'success');
          } catch (err) {
            OL.toast(`Reel generation failed: ${err.message}`, 'error');
          } finally {
            state.generating = false;
            draw();
          }
        });
      }

      // Carousel sub-tab
      const crGen = container.querySelector('#cr-gen');
      if (crGen) {
        crGen.addEventListener('click', async () => {
          state.personaId = container.querySelector('#cr-persona').value;
          state.avatarId = container.querySelector('#cr-avatar').value;
          state.formatName = container.querySelector('#cr-format').value;
          state.slideCount = container.querySelector('#cr-slides').value;
          state.visualStyle = container.querySelector('#cr-style').value;
          state.topic = container.querySelector('#cr-topic').value.trim();
          state.generating = true;
          draw();
          try {
            const res = await callArsenal('social', {
              subType: 'carousel',
              platform: `Instagram Carousel (${state.slideCount} Slides)`,
              storytellingFormat: state.formatName,
              personaId: state.personaId,
              avatarId: state.avatarId,
              topic: state.topic || state.formatName,
              slideCount: Number(state.slideCount),
              visualStyle: state.visualStyle,
              customInstructions: `Create EXACTLY ${state.slideCount} slides in the "${state.visualStyle}" visual style. Put each slide as a beat in beats[] with label "Slide 1" .. "Slide ${state.slideCount}", script = exact slide headline + body copy, visualCue = layout/design direction in ${state.visualStyle} style.`,
            }, 'auto');
            state.carouselOut = res;
            const st = getToolsStore();
            saveToolsStore({ socials: [{ id: uid('soc'), kind: 'Carousel', title: res.title || state.topic || 'Carousel', markdown: res.fullMarkdown || '', createdAt: new Date().toISOString() }, ...st.socials].slice(0, 50) });
            OL.toast('Carousel storyboard generated', 'success');
          } catch (err) {
            OL.toast(`Carousel generation failed: ${err.message}`, 'error');
          } finally {
            state.generating = false;
            draw();
          }
        });
      }

      // Text posts sub-tab
      const txGen = container.querySelector('#tx-gen');
      if (txGen) {
        txGen.addEventListener('click', async () => {
          state.personaId = container.querySelector('#tx-persona').value;
          state.avatarId = container.querySelector('#tx-avatar').value;
          state.topic = container.querySelector('#tx-topic').value.trim();
          if (!state.topic) { OL.toast('Enter a topic first', 'error'); return; }
          state.generating = true;
          draw();
          try {
            const res = await callArsenal('social', {
              subType: 'text_posts',
              platform: '5-Platform Text Suite (Instagram, Facebook, LinkedIn, X, Threads)',
              personaId: state.personaId,
              avatarId: state.avatarId,
              topic: state.topic,
              customInstructions: 'Generate EXACTLY 5 separate platform-native posts inside beats[], one for each platform with label strictly set to: "Instagram", "Facebook", "LinkedIn", "X", and "Threads". Match each platform’s native length, formatting, and rhythm.',
            }, 'auto');
            state.textOut = res;
            const st = getToolsStore();
            saveToolsStore({ socials: [{ id: uid('soc'), kind: 'Text Posts (5)', title: res.title || state.topic.slice(0, 50), markdown: res.fullMarkdown || '', createdAt: new Date().toISOString() }, ...st.socials].slice(0, 50) });
            OL.toast('Generated 5 platform-native posts', 'success');
          } catch (err) {
            OL.toast(`Generation failed: ${err.message}`, 'error');
          } finally {
            state.generating = false;
            draw();
          }
        });
      }

      // Output copy/save buttons
      container.querySelectorAll('[data-out-copy]').forEach((b) => {
        b.addEventListener('click', () => OL.copyText(b.getAttribute('data-out-copy'), 'Copied'));
      });
      container.querySelectorAll('[data-out-save]').forEach((b) => {
        b.addEventListener('click', () => {
          const title = b.getAttribute('data-out-title') || 'Social Asset';
          const content = b.getAttribute('data-out-save') || '';
          saveAsset({ title, type: 'Socials', origin: 'cos', content });
        });
      });

      // Saved tab actions
      container.querySelectorAll('[data-sv-copy]').forEach((b) => {
        b.addEventListener('click', () => {
          const it = getToolsStore().socials.find((x) => x.id === b.getAttribute('data-sv-copy'));
          if (it) OL.copyText(it.markdown || '', 'Copied');
        });
      });
      container.querySelectorAll('[data-sv-asset]').forEach((b) => {
        b.addEventListener('click', () => {
          const it = getToolsStore().socials.find((x) => x.id === b.getAttribute('data-sv-asset'));
          if (it) saveAsset({ title: it.title, type: 'Socials', origin: 'cos', content: it.markdown || '' });
        });
      });
      container.querySelectorAll('[data-sv-del]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.getAttribute('data-sv-del');
          saveToolsStore({ socials: getToolsStore().socials.filter((x) => x.id !== id) });
          draw();
        });
      });
    };

    draw();
  }

  function renderReelOutput(out) {
    const md = out.fullMarkdown || out.fullScript || '';
    const beats = Array.isArray(out.beats) ? out.beats : [];
    const hooks = Array.isArray(out.hookOptions) ? out.hookOptions : [];
    return `
      <div class="tl-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <div>
            <strong style="font-family:'Sora',sans-serif;font-size:18px;">${esc(out.title || 'Reel Script')}</strong>
            ${out.estimatedDuration ? `<span class="tl-pill" style="margin-left:8px;">${esc(out.estimatedDuration)}</span>` : ''}
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="tl-btn tl-btn--sm" data-out-copy="${esc(md)}">Copy Script</button>
            <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" data-out-save="${esc(md)}" data-out-title="${esc(out.title || 'Reel Script')}">Save to Asset Library</button>
          </div>
        </div>
        ${hooks.length ? `
          <div style="margin-bottom:14px;">
            <div style="font-size:11.5px;font-weight:800;text-transform:uppercase;color:#686469;margin-bottom:6px;">Opening Hook Options</div>
            ${hooks.map((h) => `<div style="padding:8px 10px;border-radius:8px;background:var(--yellow-tint,#fff8da);margin-bottom:6px;font-size:13px;"><span class="tl-pill tl-pill--dark" style="margin-right:6px;">${esc(h.angle)}</span>"${esc(h.hook)}"</div>`).join('')}
          </div>
        ` : ''}
        ${beats.length ? `
          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px;">
            ${beats.map((b) => `
              <div class="tl-card tl-card--soft" style="padding:12px 14px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;">
                  <strong style="font-size:13.5px;">${esc(b.label)}</strong>
                  <span class="tl-mono" style="color:#686469;">${esc(b.timeRange || '')}</span>
                </div>
                <div style="font-size:13.5px;line-height:1.55;white-space:pre-wrap;">${esc(b.script)}</div>
                ${b.visualCue ? `<div style="font-size:12px;color:#5b2d99;margin-top:5px;"><strong>Visual:</strong> ${esc(b.visualCue)}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : renderMd(md)}
        ${out.caption ? `<div style="background:#f7f6f1;padding:12px;border-radius:10px;font-size:13px;"><strong>Caption:</strong><div style="white-space:pre-wrap;margin-top:4px;">${esc(out.caption)}</div></div>` : ''}
      </div>
    `;
  }

  function renderCarouselOutput(out, styleName) {
    const md = out.fullMarkdown || '';
    const slides = Array.isArray(out.beats) ? out.beats : [];
    return `
      <div class="tl-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
          <div>
            <strong style="font-family:'Sora',sans-serif;font-size:18px;">${esc(out.title || 'Carousel Storyboard')}</strong>
            <span class="tl-pill tl-pill--lav" style="margin-left:8px;">${esc(styleName)}</span>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="tl-btn tl-btn--sm" data-out-copy="${esc(md)}">Copy All</button>
            <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" data-out-save="${esc(md)}" data-out-title="${esc(out.title || 'Carousel')}">Save to Asset Library</button>
          </div>
        </div>
        ${slides.length ? `
          <div class="tl-grid-3" style="margin-bottom:14px;">
            ${slides.map((s, i) => `
              <div class="tl-slide-card">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span class="tl-pill tl-pill--dark">Slide ${i + 1}</span>
                  <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" data-out-copy="${esc(s.script)}">Copy</button>
                </div>
                <div style="font-size:13.5px;line-height:1.5;white-space:pre-wrap;">${esc(s.script)}</div>
                ${s.visualCue ? `<div style="font-size:11.5px;color:#5b2d99;background:var(--lavender,#f0e5ff);padding:6px 8px;border-radius:7px;">Design: ${esc(s.visualCue)}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : renderMd(md)}
        ${out.caption ? `<div style="background:#f7f6f1;padding:12px;border-radius:10px;font-size:13px;"><strong>Post Caption:</strong><div style="white-space:pre-wrap;margin-top:4px;">${esc(out.caption)}</div></div>` : ''}
      </div>
    `;
  }

  function renderTextPostsOutput(out) {
    const md = out.fullMarkdown || '';
    const platforms = ['Instagram', 'Facebook', 'LinkedIn', 'X', 'Threads'];
    const beats = Array.isArray(out.beats) ? out.beats : [];
    return `
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <strong style="font-family:'Sora',sans-serif;font-size:17px;">5 Platform-Native Variants</strong>
          <div style="display:flex;gap:6px;">
            <button type="button" class="tl-btn tl-btn--sm" data-out-copy="${esc(md)}">Copy All 5</button>
            <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" data-out-save="${esc(md)}" data-out-title="${esc(out.title || '5-Platform Posts')}">Save to Asset Library</button>
          </div>
        </div>
        ${beats.length ? `
          <div class="tl-grid-2">
            ${beats.map((b, i) => `
              <div class="tl-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                  <span class="tl-pill tl-pill--dark">${esc(b.label || platforms[i] || `Platform ${i + 1}`)}</span>
                  <button type="button" class="tl-btn tl-btn--sm" data-out-copy="${esc(b.script)}">Copy Post</button>
                </div>
                <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${esc(b.script)}</div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="tl-card">${renderMd(md)}</div>`}
      </div>
    `;
  }

  function renderSocialFormatDetail(container, params) {
    ensureStyles();
    const fid = params && params.fid;
    const formats = getFormats();
    const fmt = formats.find((f) => f.id === fid) || formats[0];
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'One-to-Many Socials', route: 'tools/socials' },
      { label: fmt.name },
    ]);

    container.innerHTML = `
      <div class="tl-page" style="max-width:860px;">
        <div class="tl-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <h1 class="tl-title">${esc(fmt.name)}</h1>
              <span class="tl-pill tl-pill--lav">${esc(fmt.category)}</span>
            </div>
            <p class="tl-subtitle">${esc(fmt.summary)}</p>
          </div>
          <button type="button" class="tl-btn tl-btn--sm" id="fd-back">← All Formats</button>
        </div>

        ${fmt.example ? `
          <div class="tl-card" style="background:var(--yellow-tint,#fff8da);border-color:rgba(255,199,29,0.55);margin-bottom:16px;">
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:#856000;margin-bottom:4px;">Example</div>
            <div style="font-size:14.5px;line-height:1.55;font-weight:600;">"${esc(fmt.example)}"</div>
          </div>
        ` : ''}

        <div class="tl-card" style="margin-bottom:16px;">
          <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 12px;">Script Structure</h3>
          <div class="tl-grid-3">
            <div class="tl-card tl-card--soft" style="padding:14px;">
              <div class="tl-pill tl-pill--dark" style="margin-bottom:8px;">HOOK · 0–3s</div>
              <div style="font-size:13px;line-height:1.5;">${esc(fmt.hookGuide)}</div>
            </div>
            <div class="tl-card tl-card--soft" style="padding:14px;">
              <div class="tl-pill tl-pill--warn" style="margin-bottom:8px;">BODY · 3–45s</div>
              <div style="font-size:13px;line-height:1.5;">${esc(fmt.bodyGuide)}</div>
            </div>
            <div class="tl-card tl-card--soft" style="padding:14px;">
              <div class="tl-pill tl-pill--ok" style="margin-bottom:8px;">CTA · Final 5s</div>
              <div style="font-size:13px;line-height:1.5;">${esc(fmt.ctaGuide)}</div>
            </div>
          </div>
        </div>

        <div class="tl-card" style="margin-bottom:20px;">
          <h3 style="font-family:'Sora',sans-serif;font-size:16px;margin:0 0 10px;">Guided Questions</h3>
          <ul style="margin:0;padding-left:20px;line-height:1.65;font-size:13.5px;">
            ${(fmt.questions || []).map((q) => `<li>${esc(q)}</li>`).join('')}
          </ul>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;">
          <button type="button" class="tl-btn" id="fd-carousel">Create Carousel with This Format →</button>
          <button type="button" class="tl-btn tl-btn--primary" id="fd-reel">Create Content with This Format →</button>
        </div>
      </div>
    `;

    container.querySelector('#fd-back').addEventListener('click', () => OL.navigate('tools/socials'));
    container.querySelector('#fd-reel').addEventListener('click', () => OL.navigate('tools/socials', { sub: 'reels', formatName: fmt.name }));
    container.querySelector('#fd-carousel').addEventListener('click', () => OL.navigate('tools/socials', { sub: 'carousel', formatName: fmt.name }));
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 5: tools/ads — One-to-Many Ads (5-Stage Pipeline)
  // ═══════════════════════════════════════════════════════════════════════
  function renderAds(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'One-to-Many Ads' },
    ]);

    const STEPS = [
      { n: '01', label: 'Buyer Persona' },
      { n: '02', label: 'Audience Research' },
      { n: '03', label: 'Hook Creation' },
      { n: '04', label: 'Primary Ad Text' },
      { n: '05', label: 'Video Ad Scripts' },
    ];
    const HOOK_STYLES = ['Curiosity', 'Story', 'Question', 'Bold Claim', 'Pattern Interrupt'];
    const VIDEO_FRAMEWORKS = ['Problem - Solution', 'Before & After', 'AIDA'];

    const makeBlank = () => {
      const nb = getBrainData();
      const av = nb.avatars[0] || {};
      const off = nb.offers[0] || {};
      return {
        id: uid('ad'),
        name: `${nb.ws.name} Ad Campaign`,
        avatarId: av.id || '',
        offerId: off.id || '',
        buyerSummary: av.name ? `${av.name} — ${av.occupation || ''}` : '',
        offerSummary: off.name ? `${off.name}: ${off.promise || ''}` : '',
        problems: [],
        desires: [],
        pickedAngles: [],
        hooks: [],
        winningHooks: [],
        primaryTexts: [],
        videoScripts: [],
        updatedAt: new Date().toISOString(),
      };
    };

    let camp = getToolsStore().ads[0] || makeBlank();
    let step = 1;
    let busy = false;

    const persist = () => {
      const st = getToolsStore();
      camp.updatedAt = new Date().toISOString();
      const idx = st.ads.findIndex((c) => c.id === camp.id);
      const list = st.ads.slice();
      if (idx >= 0) list[idx] = camp;
      else list.unshift(camp);
      saveToolsStore({ ads: list.slice(0, 30) });
    };

    const draw = () => {
      const nb = getBrainData();
      const allAccountHooks = nb.personas.flatMap((p) => (p.accountHooks || []).map((h) => ({ ...h, personaName: p.name })));

      let stageHtml = '';

      if (step === 1) {
        stageHtml = `
          <div class="tl-card">
            <h2 style="font-family:'Sora',sans-serif;font-size:18px;margin:0 0 14px;">Step 01 · Buyer Persona &amp; Offer Anchor</h2>
            <div class="tl-grid-2" style="margin-bottom:14px;">
              <div class="tl-field" style="margin:0;">
                <label>Campaign Name</label>
                <input id="ad-name" class="tl-input" value="${esc(camp.name)}" />
              </div>
              <div class="tl-field" style="margin:0;">
                <label>Import from Workspace Avatars</label>
                <select id="ad-av" class="tl-select">
                  <option value="">— Select Customer Avatar —</option>
                  ${nb.avatars.map((a) => `<option value="${esc(a.id)}" ${camp.avatarId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="tl-field">
              <label>Import from Workspace Offers</label>
              <select id="ad-off" class="tl-select">
                <option value="">— Select Offer —</option>
                ${nb.offers.map((o) => `<option value="${esc(o.id)}" ${camp.offerId === o.id ? 'selected' : ''}>${esc(o.name)} (${o.price ? '$' + o.price : 'Free'})</option>`).join('')}
              </select>
            </div>
            <div class="tl-field"><label>Buyer Snapshot</label><textarea id="ad-buyer" class="tl-textarea" style="min-height:76px;">${esc(camp.buyerSummary)}</textarea></div>
            <div class="tl-field"><label>Offer &amp; Core Promise</label><textarea id="ad-offer-sum" class="tl-textarea" style="min-height:76px;">${esc(camp.offerSummary)}</textarea></div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="tl-btn tl-btn--primary" id="ad-next-2">Continue to Audience Research →</button>
            </div>
          </div>
        `;
      } else if (step === 2) {
        stageHtml = `
          <div class="tl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
              <div>
                <h2 style="font-family:'Sora',sans-serif;font-size:18px;margin:0;">Step 02 · Audience Research (10 Problems &amp; 10 Desires)</h2>
                <div style="font-size:13px;color:#686469;margin-top:3px;">Click items to star the sharpest angles to carry into your hooks.</div>
              </div>
              <button type="button" class="tl-btn tl-btn--primary" id="ad-gen-research" ${busy ? 'disabled' : ''}>${busy ? 'Researching…' : 'Generate 10 Problems & 10 Desires'}</button>
            </div>
            ${(camp.problems.length || camp.desires.length) ? `
              <div class="tl-grid-2" style="margin-bottom:16px;">
                <div>
                  <div class="tl-section-label" style="margin-top:0;">10 Core Problems (${camp.problems.length})</div>
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    ${camp.problems.map((pr, i) => `
                      <div class="tl-selectable ${camp.pickedAngles.includes(pr) ? 'is-picked' : ''}" data-toggle-angle="${esc(pr)}">
                        <span class="tl-mono" style="opacity:0.6;">${String(i + 1).padStart(2, '0')}</span>
                        <span>${esc(pr)}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
                <div>
                  <div class="tl-section-label" style="margin-top:0;">10 Core Desires (${camp.desires.length})</div>
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    ${camp.desires.map((ds, i) => `
                      <div class="tl-selectable ${camp.pickedAngles.includes(ds) ? 'is-picked' : ''}" data-toggle-angle="${esc(ds)}">
                        <span class="tl-mono" style="opacity:0.6;">${String(i + 1).padStart(2, '0')}</span>
                        <span>${esc(ds)}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            ` : '<div class="tl-empty"><p style="margin:0;">Click <strong>Generate 10 Problems &amp; 10 Desires</strong> to extract conversion research from your Avatar &amp; Offer.</p></div>'}
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button type="button" class="tl-btn" data-step-go="1">← Back</button>
              <button type="button" class="tl-btn tl-btn--primary" data-step-go="3">Continue to Hook Creation →</button>
            </div>
          </div>
        `;
      } else if (step === 3) {
        stageHtml = `
          <div class="tl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
              <div>
                <h2 style="font-family:'Sora',sans-serif;font-size:18px;margin:0;">Step 03 · Hook Creation (5 Styles + Account Hooks)</h2>
                <div style="font-size:13px;color:#686469;margin-top:3px;">Click hooks to select winners (${camp.winningHooks.length} selected) for Primary Ad Text &amp; Video Scripts.</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="tl-btn" id="ad-imp-hooks">Import from Account Hooks (${allAccountHooks.length})</button>
                <button type="button" class="tl-btn tl-btn--primary" id="ad-gen-hooks" ${busy ? 'disabled' : ''}>${busy ? 'Generating…' : 'Generate 5-Style Ad Hooks'}</button>
              </div>
            </div>
            ${camp.hooks.length ? `
              <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
                ${camp.hooks.map((h) => {
                  const picked = camp.winningHooks.includes(h.text);
                  return `
                    <div class="tl-selectable ${picked ? 'is-picked' : ''}" data-pick-hook="${esc(h.text)}">
                      <span class="tl-pill ${picked ? 'tl-pill--dark' : 'tl-pill--lav'}" style="flex-shrink:0;">${esc(h.style || 'Hook')}</span>
                      <span style="flex:1;font-weight:${picked ? '700' : '500'};">"${esc(h.text)}"</span>
                      <span style="font-size:12px;color:#787479;">${picked ? '★ Winner' : 'Select'}</span>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : '<div class="tl-empty"><p style="margin:0;">Generate hooks across Curiosity, Story, Question, Bold Claim, and Pattern Interrupt — or import your brand Account Hooks.</p></div>'}
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button type="button" class="tl-btn" data-step-go="2">← Back</button>
              <button type="button" class="tl-btn tl-btn--primary" data-step-go="4">Continue to Primary Ad Text →</button>
            </div>
          </div>
        `;
      } else if (step === 4) {
        stageHtml = `
          <div class="tl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
              <div>
                <h2 style="font-family:'Sora',sans-serif;font-size:18px;margin:0;">Step 04 · Meta Primary Ad Text</h2>
                <div style="font-size:13px;color:#686469;margin-top:3px;">Anchored to your ${camp.winningHooks.length || 'top'} winning hook(s).</div>
              </div>
              <button type="button" class="tl-btn tl-btn--primary" id="ad-gen-primary" ${busy ? 'disabled' : ''}>${busy ? 'Writing Ad Copy…' : 'Generate Primary Ad Text'}</button>
            </div>
            ${camp.primaryTexts.length ? `
              <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:16px;">
                ${camp.primaryTexts.map((pt, i) => `
                  <div class="tl-card tl-card--soft" style="padding:14px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                      <strong style="font-size:14px;">Variant ${i + 1}: ${esc(pt.headline || 'Meta Primary Text')}</strong>
                      <button type="button" class="tl-btn tl-btn--sm" data-ad-copy="${esc(`${pt.headline || ''}\n\n${pt.body || ''}`)}">Copy</button>
                    </div>
                    <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${esc(pt.body || '')}</div>
                    ${pt.cta ? `<div style="margin-top:8px;"><span class="tl-pill tl-pill--dark">CTA: ${esc(pt.cta)}</span></div>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : '<div class="tl-empty"><p style="margin:0;">Click <strong>Generate Primary Ad Text</strong> to craft scroll-stopping Meta ad copy from your chosen hooks.</p></div>'}
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button type="button" class="tl-btn" data-step-go="3">← Back</button>
              <button type="button" class="tl-btn tl-btn--primary" data-step-go="5">Continue to Video Ad Scripts →</button>
            </div>
          </div>
        `;
      } else if (step === 5) {
        const exportMd = buildAdsMarkdown(camp);
        stageHtml = `
          <div class="tl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
              <div>
                <h2 style="font-family:'Sora',sans-serif;font-size:18px;margin:0;">Step 05 · Video Ad Scripts (3 Proven Frameworks)</h2>
                <div style="font-size:13px;color:#686469;margin-top:3px;">Problem - Solution · Before &amp; After · AIDA</div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="tl-btn tl-btn--primary" id="ad-gen-videos" ${busy ? 'disabled' : ''}>${busy ? 'Writing Scripts…' : 'Generate 3 Video Ad Scripts'}</button>
                <button type="button" class="tl-btn" id="ad-save-asset">Save Campaign to Assets</button>
                <button type="button" class="tl-btn" id="ad-sync-zd">Sync to ZeroDrive</button>
              </div>
            </div>
            ${camp.videoScripts.length ? `
              <div style="display:flex;flex-direction:column;gap:14px;margin-bottom:16px;">
                ${camp.videoScripts.map((vs, i) => `
                  <div class="tl-card tl-card--soft" style="padding:16px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                      <span class="tl-pill tl-pill--dark">${esc(vs.framework || VIDEO_FRAMEWORKS[i] || 'Video Ad')}</span>
                      <button type="button" class="tl-btn tl-btn--sm" data-ad-copy="${esc(vs.script || '')}">Copy Script</button>
                    </div>
                    <div style="font-size:13.5px;line-height:1.6;white-space:pre-wrap;">${esc(vs.script || '')}</div>
                  </div>
                `).join('')}
              </div>
            ` : '<div class="tl-empty"><p style="margin:0;">Generate 3 complete ready-to-film video ad scripts across <strong>Problem - Solution</strong>, <strong>Before &amp; After</strong>, and <strong>AIDA</strong>.</p></div>'}
            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button type="button" class="tl-btn" data-step-go="4">← Back</button>
              <button type="button" class="tl-btn" data-ad-copy="${esc(exportMd)}">Copy Full Campaign Pack</button>
            </div>
          </div>
        `;
      }

      container.innerHTML = `
        <div class="tl-page">
          <div class="tl-header">
            <div>
              <h1 class="tl-title">One-to-Many Ads</h1>
              <p class="tl-subtitle">Move cleanly from Buyer Persona → Research → 5-Style Hooks → Primary Text → 3-Framework Video Scripts.</p>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="tl-btn tl-btn--sm" id="ad-new">+ New Campaign</button>
              <button type="button" class="tl-btn tl-btn--sm" id="ad-back">← All Tools</button>
            </div>
          </div>

          <div class="tl-steps">
            ${STEPS.map((s, idx) => `
              <button type="button" class="tl-step ${step === idx + 1 ? 'is-active' : ''}" data-step-go="${idx + 1}">
                <span class="tl-step-num">${s.n}</span>
                <span class="tl-step-lbl">${s.label}</span>
              </button>
            `).join('')}
          </div>

          ${stageHtml}
        </div>
      `;

      const syncStep1Inputs = () => {
        const nameEl = container.querySelector('#ad-name');
        const buyerEl = container.querySelector('#ad-buyer');
        const offerEl = container.querySelector('#ad-offer-sum');
        if (nameEl) camp.name = nameEl.value.trim() || camp.name;
        if (buyerEl) camp.buyerSummary = buyerEl.value.trim();
        if (offerEl) camp.offerSummary = offerEl.value.trim();
      };

      container.querySelector('#ad-back').addEventListener('click', () => OL.navigate('tools'));
      container.querySelector('#ad-new').addEventListener('click', () => { camp = makeBlank(); step = 1; draw(); });
      container.querySelectorAll('[data-step-go]').forEach((b) => {
        b.addEventListener('click', () => {
          if (step === 1) { syncStep1Inputs(); persist(); }
          step = Number(b.getAttribute('data-step-go'));
          draw();
        });
      });

      // Step 1 bindings
      const adAv = container.querySelector('#ad-av');
      if (adAv) adAv.addEventListener('change', () => {
        syncStep1Inputs();
        camp.avatarId = adAv.value;
        const a = nb.avatars.find((x) => x.id === adAv.value);
        if (a) camp.buyerSummary = `${a.name} (${a.occupation || ''}). Biggest fear: ${a.biggestFear || ''}. Biggest desire: ${a.biggestDesire || ''}.`;
        persist();
        draw();
      });
      const adOff = container.querySelector('#ad-off');
      if (adOff) adOff.addEventListener('change', () => {
        syncStep1Inputs();
        camp.offerId = adOff.value;
        const o = nb.offers.find((x) => x.id === adOff.value);
        if (o) camp.offerSummary = `${o.name} (${o.price ? '$' + o.price : 'Free'}): ${o.promise || ''}. Guarantee: ${o.guarantee || ''}`;
        persist();
        draw();
      });
      const next2 = container.querySelector('#ad-next-2');
      if (next2) next2.addEventListener('click', () => {
        syncStep1Inputs();
        persist();
        step = 2;
        draw();
      });

      // Step 2 bindings
      const genRes = container.querySelector('#ad-gen-research');
      if (genRes) {
        genRes.addEventListener('click', async () => {
          busy = true;
          draw();
          try {
            const prompt = `For this buyer: "${camp.buyerSummary}" and offer: "${camp.offerSummary}", list EXACTLY 10 acute Problems (prefixed P1..P10) and EXACTLY 10 vivid Desires (prefixed D1..D10) for paid Meta ads. Format strictly as:\nPROBLEMS:\n- ...\nDESIRES:\n- ...`;
            const res = await callArsenal('ads', { step: 'research', buyer: camp.buyerSummary, offer: camp.offerSummary, avatarId: camp.avatarId, offerId: camp.offerId }, 'auto', prompt);
            if (Array.isArray(res.problems) && res.problems.length) {
              camp.problems = res.problems.slice(0, 10);
              camp.desires = (res.desires || []).slice(0, 10);
            } else {
              const parsed = parseProblemsDesires(res.fullMarkdown || res.reply || '');
              camp.problems = parsed.problems;
              camp.desires = parsed.desires;
            }
            persist();
            OL.toast(`Extracted ${camp.problems.length} problems & ${camp.desires.length} desires`, 'success');
          } catch (err) {
            OL.toast(`Research failed: ${err.message}`, 'error');
          } finally {
            busy = false;
            draw();
          }
        });
      }
      container.querySelectorAll('[data-toggle-angle]').forEach((el) => {
        el.addEventListener('click', () => {
          const val = el.getAttribute('data-toggle-angle');
          if (camp.pickedAngles.includes(val)) camp.pickedAngles = camp.pickedAngles.filter((x) => x !== val);
          else camp.pickedAngles.push(val);
          persist();
          draw();
        });
      });

      // Step 3 bindings
      const impHooks = container.querySelector('#ad-imp-hooks');
      if (impHooks) {
        impHooks.addEventListener('click', () => {
          if (!allAccountHooks.length) { OL.toast('No saved Account Hooks in your Founder Personas yet', 'info'); return; }
          const existing = new Set(camp.hooks.map((h) => h.text));
          const added = allAccountHooks.filter((h) => h.text && !existing.has(h.text)).map((h) => ({ style: `Account Hook · ${h.angle || 'Brand'}`, text: h.text }));
          camp.hooks = [...added, ...camp.hooks];
          persist();
          OL.toast(`Imported ${added.length} Account Hooks`, 'success');
          draw();
        });
      }
      const genHooks = container.querySelector('#ad-gen-hooks');
      if (genHooks) {
        genHooks.addEventListener('click', async () => {
          busy = true;
          draw();
          try {
            const angles = camp.pickedAngles.length ? camp.pickedAngles.join('; ') : [...camp.problems.slice(0, 3), ...camp.desires.slice(0, 3)].join('; ');
            const prompt = `Generate 10 high-converting paid ad hooks (2 for each of these 5 styles: ${HOOK_STYLES.join(', ')}) for Buyer: "${camp.buyerSummary}", Offer: "${camp.offerSummary}", Angles: "${angles}". Format each line as: [Style] Hook text`;
            const res = await callArsenal('ads', { step: 'hooks', buyer: camp.buyerSummary, offer: camp.offerSummary, angles: camp.pickedAngles, styles: HOOK_STYLES }, 'auto', prompt);
            let incoming = [];
            if (Array.isArray(res.hooks) && res.hooks.length) {
              incoming = res.hooks.map((h) => ({ style: h.style || h.angle || 'Curiosity', text: h.hook || h.text || String(h) }));
            } else {
              incoming = parseStyledHooks(res.fullMarkdown || res.reply || '', HOOK_STYLES);
            }
            camp.hooks = [...incoming, ...camp.hooks];
            persist();
            OL.toast(`Generated ${incoming.length} 5-style ad hooks`, 'success');
          } catch (err) {
            OL.toast(`Hook generation failed: ${err.message}`, 'error');
          } finally {
            busy = false;
            draw();
          }
        });
      }
      container.querySelectorAll('[data-pick-hook]').forEach((el) => {
        el.addEventListener('click', () => {
          const txt = el.getAttribute('data-pick-hook');
          if (camp.winningHooks.includes(txt)) camp.winningHooks = camp.winningHooks.filter((x) => x !== txt);
          else camp.winningHooks.push(txt);
          persist();
          draw();
        });
      });

      // Step 4 bindings
      const genPrimary = container.querySelector('#ad-gen-primary');
      if (genPrimary) {
        genPrimary.addEventListener('click', async () => {
          busy = true;
          draw();
          try {
            const hooksUse = camp.winningHooks.length ? camp.winningHooks : camp.hooks.slice(0, 3).map((h) => h.text);
            const prompt = `Write 3 distinct Meta Primary Ad Text variants anchored to these winning hooks: ${hooksUse.join(' | ')}. Offer: ${camp.offerSummary}. Separate each variant clearly with "### Variant 1", "### Variant 2", "### Variant 3" and include a crisp Headline and CTA.`;
            const res = await callArsenal('ads', { step: 'primary_text', buyer: camp.buyerSummary, offer: camp.offerSummary, hooks: hooksUse }, 'auto', prompt);
            if (Array.isArray(res.primaryTexts) && res.primaryTexts.length) {
              camp.primaryTexts = res.primaryTexts;
            } else {
              camp.primaryTexts = parseMarkdownVariants(res.fullMarkdown || res.reply || '', 'Primary Ad Variant');
            }
            persist();
            OL.toast(`Generated ${camp.primaryTexts.length} primary ad text variants`, 'success');
          } catch (err) {
            OL.toast(`Primary text failed: ${err.message}`, 'error');
          } finally {
            busy = false;
            draw();
          }
        });
      }

      // Step 5 bindings
      const genVideos = container.querySelector('#ad-gen-videos');
      if (genVideos) {
        genVideos.addEventListener('click', async () => {
          busy = true;
          draw();
          try {
            const hooksUse = camp.winningHooks.length ? camp.winningHooks : camp.hooks.slice(0, 3).map((h) => h.text);
            const prompt = `Write 3 complete 45-second Video Ad Scripts using these exact 3 frameworks:\n### Problem - Solution\n### Before & After\n### AIDA\nAnchor them to winning hooks: ${hooksUse.join(' | ')} and offer: ${camp.offerSummary}. Include spoken copy + brief visual cues.`;
            const res = await callArsenal('ads', { step: 'video_scripts', buyer: camp.buyerSummary, offer: camp.offerSummary, hooks: hooksUse, frameworks: VIDEO_FRAMEWORKS }, 'auto', prompt);
            if (Array.isArray(res.videoScripts) && res.videoScripts.length) {
              camp.videoScripts = res.videoScripts;
            } else {
              camp.videoScripts = parseMarkdownVariants(res.fullMarkdown || res.reply || '', 'Video Ad Script').map((v, i) => ({
                framework: v.headline || VIDEO_FRAMEWORKS[i] || `Framework ${i + 1}`,
                script: v.body,
              }));
            }
            persist();
            OL.toast('Generated 3 Video Ad Scripts', 'success');
          } catch (err) {
            OL.toast(`Video script failed: ${err.message}`, 'error');
          } finally {
            busy = false;
            draw();
          }
        });
      }

      const saveCamp = container.querySelector('#ad-save-asset');
      if (saveCamp) saveCamp.addEventListener('click', () => saveAsset({ title: camp.name, type: 'Scripts', origin: 'cos', content: buildAdsMarkdown(camp) }));
      const syncCamp = container.querySelector('#ad-sync-zd');
      if (syncCamp) syncCamp.addEventListener('click', () => syncZD(camp.name, buildAdsMarkdown(camp), 'ads'));
      container.querySelectorAll('[data-ad-copy]').forEach((b) => {
        b.addEventListener('click', () => OL.copyText(b.getAttribute('data-ad-copy'), 'Copied'));
      });
    };

    draw();
  }

  function parseProblemsDesires(md) {
    const lines = String(md || '').split('\n');
    const problems = [];
    const desires = [];
    let mode = 'problems';
    for (const raw of lines) {
      const l = raw.trim();
      if (/desire/i.test(l) && l.length < 40) { mode = 'desires'; continue; }
      if (/problem|pain/i.test(l) && l.length < 40) { mode = 'problems'; continue; }
      const m = l.match(/^(?:[-*•]|\d+[.)]|P\d+[:.)]?|D\d+[:.)]?)\s+(.+)$/);
      if (m && m[1].trim()) {
        const clean = m[1].replace(/^\*\*|\*\*$/g, '').trim();
        if (mode === 'desires') desires.push(clean);
        else problems.push(clean);
      }
    }
    return { problems: problems.slice(0, 10), desires: desires.slice(0, 10) };
  }

  function parseStyledHooks(md, styles) {
    const out = [];
    String(md || '').split('\n').forEach((line) => {
      const l = line.trim().replace(/^[-*•\d.)]+\s*/, '');
      if (!l || l.length < 12) return;
      const m = l.match(/^\[([^\]]+)\]\s*(.+)$/) || l.match(/^\*\*([^*:]+):?\*\*\s*(.+)$/);
      if (m) {
        out.push({ style: m[1].trim(), text: m[2].replace(/^["']|["']$/g, '').trim() });
      } else if (l.length > 20 && !/^#/.test(l)) {
        out.push({ style: styles[out.length % styles.length], text: l.replace(/^["']|["']$/g, '').trim() });
      }
    });
    return out.slice(0, 15);
  }

  function parseMarkdownVariants(md, fallbackTitle) {
    const parts = String(md || '').split(/\n(?=###?\s+)/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      return parts.map((blk, i) => {
        const lines = blk.split('\n');
        const head = lines[0].replace(/^#+\s*/, '').trim() || `${fallbackTitle} ${i + 1}`;
        return { headline: head, body: lines.slice(1).join('\n').trim() || blk };
      });
    }
    return [{ headline: fallbackTitle, body: String(md || '').trim() }];
  }

  function buildAdsMarkdown(camp) {
    const lines = [`# ${camp.name}`, `\n**Buyer:** ${camp.buyerSummary}`, `**Offer:** ${camp.offerSummary}`];
    if (camp.winningHooks.length) {
      lines.push('\n## Winning Hooks', ...camp.winningHooks.map((h) => `- ${h}`));
    }
    if (camp.primaryTexts.length) {
      lines.push('\n## Primary Ad Text', ...camp.primaryTexts.map((p, i) => `### Variant ${i + 1}: ${p.headline || ''}\n${p.body || ''}`));
    }
    if (camp.videoScripts.length) {
      lines.push('\n## Video Ad Scripts', ...camp.videoScripts.map((v) => `### ${v.framework || 'Script'}\n${v.script || ''}`));
    }
    return lines.join('\n');
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ROUTE 6: tools/framework — Framework Extractor
  // ═══════════════════════════════════════════════════════════════════════
  function renderFrameworkExtractor(container) {
    ensureStyles();
    OL.setBreadcrumb([
      { label: 'Tools', route: 'tools' },
      { label: 'Framework Extractor' },
    ]);

    const makeBlank = () => {
      const nb = getBrainData();
      return {
        id: uid('fw'),
        name: 'Untitled Framework',
        personaId: (nb.personas[0] && nb.personas[0].id) || '',
        audience: (nb.avatars[0] && nb.avatars[0].name) || '',
        rawNotes: '',
        output: null,
        updatedAt: new Date().toISOString(),
      };
    };

    let current = getToolsStore().frameworks[0] || makeBlank();
    let busy = false;

    const persist = (fw) => {
      const st = getToolsStore();
      fw.updatedAt = new Date().toISOString();
      const idx = st.frameworks.findIndex((x) => x.id === fw.id);
      const list = st.frameworks.slice();
      if (idx >= 0) list[idx] = fw;
      else list.unshift(fw);
      saveToolsStore({ frameworks: list.slice(0, 40) });
    };

    const draw = () => {
      const nb = getBrainData();
      const store = getToolsStore();
      const out = current.output;

      container.innerHTML = `
        <div class="tl-page">
          <div class="tl-header">
            <div>
              <h1 class="tl-title">Framework Extractor</h1>
              <p class="tl-subtitle">Turn messy notes, client call transcripts, or bullet points into a named, teachable step-by-step methodology.</p>
            </div>
            <button type="button" class="tl-btn tl-btn--sm" id="fw-back">← All Tools</button>
          </div>

          <div class="tl-split">
            <aside class="tl-rail">
              <button type="button" class="tl-btn tl-btn--primary" style="width:100%;justify-content:center;" id="fw-new">+ New Framework</button>
              <div class="tl-rail-list">
                ${store.frameworks.length ? store.frameworks.map((f) => `
                  <div class="tl-rail-item ${f.id === current.id ? 'is-active' : ''}" data-fw-pick="${esc(f.id)}">
                    <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(f.name || 'Untitled')}</div>
                    <button type="button" class="tl-btn tl-btn--ghost tl-btn--sm" style="padding:2px 6px;color:#b42318;" data-fw-del="${esc(f.id)}">×</button>
                  </div>
                `).join('') : '<div style="font-size:12px;color:#787479;padding:12px 4px;">Saved frameworks appear here.</div>'}
              </div>
            </aside>

            <main style="display:flex;flex-direction:column;gap:18px;">
              <div class="tl-card">
                <div class="tl-grid-2" style="margin-bottom:14px;">
                  <div class="tl-field" style="margin:0;">
                    <label>Target Audience</label>
                    <input id="fw-aud" class="tl-input" value="${esc(current.audience || '')}" placeholder="e.g. Overloaded 7-figure founders" />
                  </div>
                  <div class="tl-field" style="margin:0;">
                    <label>Founder Persona</label>
                    <select id="fw-persona" class="tl-select">
                      ${nb.personas.length ? nb.personas.map((p) => `<option value="${esc(p.id)}" ${current.personaId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('') : '<option value="">Default</option>'}
                    </select>
                  </div>
                </div>
                <div class="tl-field">
                  <label>Raw Process Notes, Transcript, or Bullet Points</label>
                  <textarea id="fw-notes" class="tl-textarea" style="min-height:150px;" placeholder="Paste how you actually get results for clients, raw voice memo transcript, or messy SOP bullets…">${esc(current.rawNotes || '')}</textarea>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="tl-btn tl-btn--primary" id="fw-run" ${busy ? 'disabled' : ''}>${busy ? 'Extracting Methodology…' : 'Extract Teachable Framework'}</button>
                </div>
              </div>

              ${out ? `
                <div class="tl-card">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:14px;">
                    <div>
                      <span class="tl-pill tl-pill--warn" style="margin-bottom:6px;">Extracted Methodology</span>
                      <h2 style="font-family:'Sora',sans-serif;font-size:21px;margin:0;">${esc(out.name || current.name)}</h2>
                      ${out.visualMetaphor ? `<p style="font-size:13.5px;color:#5b2d99;margin:6px 0 0;"><strong>Visual Metaphor:</strong> ${esc(out.visualMetaphor)}</p>` : ''}
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="tl-btn tl-btn--sm" id="fw-copy">Copy</button>
                      <button type="button" class="tl-btn tl-btn--primary tl-btn--sm" id="fw-save-asset">Save to Asset Library</button>
                      <button type="button" class="tl-btn tl-btn--sm" id="fw-sync-zd">Sync to ZeroDrive</button>
                    </div>
                  </div>
                  ${Array.isArray(out.pillars) && out.pillars.length ? `
                    <div class="tl-grid-2" style="margin-bottom:14px;">
                      ${out.pillars.map((pl, i) => `
                        <div class="tl-card tl-card--soft" style="padding:14px;">
                          <div class="tl-pill tl-pill--dark" style="margin-bottom:6px;">Step ${i + 1}</div>
                          <div style="font-family:'Sora',sans-serif;font-size:15px;font-weight:600;margin-bottom:4px;">${esc(pl.name || pl.title || '')}</div>
                          <div style="font-size:13px;color:#4a464b;line-height:1.5;">${esc(pl.description || pl.detail || '')}</div>
                        </div>
                      `).join('')}
                    </div>
                  ` : ''}
                  ${renderMd(out.fullMarkdown || '')}
                </div>
              ` : '<div class="tl-empty"><p style="margin:0;">Paste your raw notes above to distill a memorable, teachable signature framework.</p></div>'}
            </main>
          </div>
        </div>
      `;

      container.querySelector('#fw-back').addEventListener('click', () => OL.navigate('tools'));
      container.querySelector('#fw-new').addEventListener('click', () => { current = makeBlank(); draw(); });
      container.querySelectorAll('[data-fw-pick]').forEach((item) => {
        item.addEventListener('click', (e) => {
          if (e.target.closest('[data-fw-del]')) return;
          const f = getToolsStore().frameworks.find((x) => x.id === item.getAttribute('data-fw-pick'));
          if (f) { current = JSON.parse(JSON.stringify(f)); draw(); }
        });
      });
      container.querySelectorAll('[data-fw-del]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = b.getAttribute('data-fw-del');
          const list = getToolsStore().frameworks.filter((x) => x.id !== id);
          saveToolsStore({ frameworks: list });
          if (current.id === id) current = list[0] || makeBlank();
          draw();
        });
      });

      container.querySelector('#fw-run').addEventListener('click', async () => {
        current.audience = container.querySelector('#fw-aud').value.trim();
        current.personaId = container.querySelector('#fw-persona').value;
        current.rawNotes = container.querySelector('#fw-notes').value.trim();
        if (!current.rawNotes) { OL.toast('Paste your raw notes or transcript first', 'error'); return; }
        busy = true;
        draw();
        try {
          const fallbackPrompt = `Distill these raw process notes for target audience "${current.audience}" into a crisp, memorable, teachable proprietary framework. Include:\n1. **Named Methodology** (memorable 2-4 word name)\n2. **One-Sentence Promise**\n3. **Visual Metaphor** (simple diagram/image to teach it on a whiteboard)\n4. **Step-by-Step Pillars** (3 to 5 crisp named stages with what it fixes & concrete output)\n5. **How to Pitch It in 30 Seconds**\n\nRaw notes:\n${current.rawNotes}`;
          const res = await callArsenal('framework', {
            rawNotes: current.rawNotes,
            audience: current.audience,
            personaId: current.personaId,
          }, 'auto', fallbackPrompt);
          const md = res.fullMarkdown || res.reply || '';
          const firstHeading = (md.match(/^#+\s+(.+)$/m) || [])[1] || res.name || res.title || 'Extracted Framework';
          current.name = res.name || res.title || firstHeading.replace(/\*\*/g, '').slice(0, 64);
          current.output = {
            name: current.name,
            visualMetaphor: res.visualMetaphor || '',
            pillars: Array.isArray(res.pillars) ? res.pillars : [],
            fullMarkdown: md,
          };
          persist(current);
          OL.toast(`Extracted "${current.name}"`, 'success');
        } catch (err) {
          OL.toast(`Extraction failed: ${err.message}`, 'error');
        } finally {
          busy = false;
          draw();
        }
      });

      if (out) {
        const md = out.fullMarkdown || '';
        const cp = container.querySelector('#fw-copy');
        if (cp) cp.addEventListener('click', () => OL.copyText(md, 'Framework copied'));
        const sa = container.querySelector('#fw-save-asset');
        if (sa) sa.addEventListener('click', () => saveAsset({ title: current.name, type: 'Playbooks', origin: 'cos', content: md }));
        const zd = container.querySelector('#fw-sync-zd');
        if (zd) zd.addEventListener('click', () => syncZD(current.name, md, 'frameworks'));
      }
    };

    draw();
  }

  // ───────────────────────── REGISTER ROUTES ─────────────────────────
  OL.registerRoute('tools', renderToolsHub);
  OL.registerRoute('tools/presentations', renderPresentations);
  OL.registerRoute('tools/emails', renderEmails);
  OL.registerRoute('tools/socials', renderSocials);
  OL.registerRoute('tools/socials/format/:fid', renderSocialFormatDetail);
  OL.registerRoute('tools/ads', renderAds);
  OL.registerRoute('tools/framework', renderFrameworkExtractor);
})();
