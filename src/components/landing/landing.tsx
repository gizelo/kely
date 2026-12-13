import Link from "next/link";
import { Wordmark } from "../studio/ui";
import { SiteForm } from "./site-form";
import { LANDING_EXAMPLE } from "./example";

function HeroExample() {
  const example = LANDING_EXAMPLE;
  return (
    <figure id="example" className="l-figure">
      <div className="l-figure-row">
        <div className="s-sheet s-stack" style={{ flex: "1 1 320px", minWidth: 0, padding: 26 }}>
          <span className="caption muted">{example.byline}</span>
          {example.paragraphs.map((paragraph, index) => <p key={index} className="post-text" style={{ fontSize: 17, lineHeight: "26px" }}>{paragraph}</p>)}
          {example.source && <div className="k-source"><b>{example.source.title}</b><q>{example.source.quote}</q></div>}
        </div>
        {example.slide.kind === "image"
          ? <div className="l-demo-slide"><img src={example.slide.src} alt={example.slide.alt} width={1080} height={1350} fetchPriority="high" /></div>
          : (
            <div className="ky-slide" style={{ flex: "0 0 200px", width: 200, height: 250 }} role="img" aria-label={example.slide.alt}>
              <div style={{ display: "flex", justifyContent: "space-between", font: "800 10px/1 var(--font-sans)", letterSpacing: "0.04em" }}><span>— KELY</span><span>1/5</span></div>
              <div style={{ font: "800 27px/1.02 var(--font-serif)" }}>Three questions before a <span className="ky-hl">single word.</span></div>
              <div style={{ font: "500 10px/1 var(--font-sans)" }}>Kely</div>
            </div>
          )}
      </div>
      <figcaption className="ui-small s-row">
        <span style={{ background: "var(--kely-voice)", color: "var(--on-kely)", borderRadius: 999, padding: "2px 10px", fontWeight: 800 }}>{example.badge}</span>
        {example.caption}
      </figcaption>
    </figure>
  );
}

export function Landing() {
  return (
    <div className="l-page">
      <a className="k-skip" href="#main">Skip to the page</a>
      <section className="l-band l-hero">
        <div className="l-in">
          <header className="l-header">
            <Wordmark href="/" size={36} />
            <nav className="l-nav" aria-label="Main">
              <a className="l-nav-anchor" href="#how">How it works</a>
              <a className="l-nav-anchor" href="#example">An example</a>
              <Link className="k-btn k-btn-secondary" href="/studio/sign-in" style={{ minHeight: 44 }}>Sign in</Link>
            </nav>
          </header>
          <main id="main" className="l-hero-grid" tabIndex={-1}>
            <div className="l-hero-copy">
              <h1 className="l-h1">Posts about your product that only <i>you</i> could have written.</h1>
              <p className="l-lead">Kely reads your site, asks you three questions about what really happened, and hands back three different posts, with slides set in your brand. You choose one. Kely does the rest.</p>
              <SiteForm note="No card. Kely keeps only what it can quote from your site." />
            </div>
            <HeroExample />
          </main>
        </div>
      </section>

      <section id="how" className="l-band l-section" aria-labelledby="how-title">
        <div className="l-in s-stack" style={{ gap: 28 }}>
          <h2 id="how-title" className="l-h2">Three steps, about ten minutes of your time.</h2>
          <ol className="l-steps" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            <li className="l-card">
              <span className="l-num" aria-hidden="true">1</span>
              <h3 className="title-m">Kely reads your site</h3>
              <p className="ui-body muted">What the product does, for whom, how you talk, your colours, logo and pictures. Each fact keeps the sentence it came from.</p>
              <div className="k-source"><b>From fieldnote.app</b><q>Tag every customer interview in under a minute.</q></div>
            </li>
            <li className="l-card">
              <span className="l-num" aria-hidden="true">2</span>
              <h3 className="title-m">Kely asks three questions</h3>
              <p className="ui-body muted">Only what isn&apos;t on your site: what happened, the number, what went wrong. Type an answer or tap a suggestion.</p>
              <div className="k-bubble k-bubble-kely" style={{ fontSize: 18, lineHeight: "26px" }}><span className="k-speaker">— Kely</span>Your site says &ldquo;faster&rdquo;. How much faster, in real numbers?</div>
            </li>
            <li className="l-card">
              <span className="l-num" aria-hidden="true">3</span>
              <h3 className="title-m">You pick one of three</h3>
              <p className="ui-body muted">Each version rests on a different answer. Pick, edit, download the post with its slides.</p>
              <div className="s-stack" style={{ gap: 8 }} aria-hidden="true">
                <div className="k-pitch is-selected is-static" style={{ padding: "12px 16px" }}><span className="k-pitch-top"><span>1 · The story</span></span></div>
                <div className="k-pitch is-static" style={{ padding: "12px 16px", background: "var(--surface-studio)" }}><span className="k-pitch-top"><span>2 · The result first</span></span></div>
                <div className="k-pitch is-static" style={{ padding: "12px 16px", background: "var(--surface-studio)" }}><span className="k-pitch-top"><span>3 · Problem and fix</span></span></div>
              </div>
            </li>
          </ol>
          <p className="ui-small muted">Fieldnote, here and below, is an invented product used to show the steps.</p>
        </div>
      </section>

      <section className="l-band" style={{ background: "var(--surface-sheet)", paddingBlock: 72 }} aria-labelledby="demo-title">
        <div className="l-in s-stack" style={{ gap: 28 }}>
          <div className="s-row is-between" style={{ alignItems: "flex-end", gap: 16 }}>
            <h2 id="demo-title" className="l-h2" style={{ maxWidth: 760 }}>One sentence in. Three posts and the slides out.</h2>
            <p className="ui-body muted" style={{ maxWidth: 420 }}>The same idea, told three ways, after its owner answered three questions.</p>
          </div>
          <div className="l-demo">
            <div className="s-stack">
              <span className="caption muted">The idea</span>
              <div className="k-bubble k-bubble-owner" style={{ alignSelf: "stretch", maxWidth: "none" }}>We launched auto-tagging: interviews get tagged in under a minute.</div>
            </div>
            <div className="s-stack" aria-hidden="true">
              <span className="caption muted">Three versions</span>
              <div className="k-pitch is-selected is-static"><span className="k-pitch-top"><span>1 · The story</span></span><span className="k-pitch-title">Starts with Lena&apos;s Friday afternoons</span><span className="k-pitch-hook">&ldquo;For a year, Lena blocked every Friday afternoon for the same job.&rdquo;</span></div>
              <div className="k-pitch is-static" style={{ background: "var(--surface-studio)" }}><span className="k-pitch-top"><span>2 · The result first</span></span><span className="k-pitch-title">Leads with 40 seconds and the beta result</span></div>
              <div className="k-pitch is-static" style={{ background: "var(--surface-studio)" }}><span className="k-pitch-top"><span>3 · Problem and fix</span></span><span className="k-pitch-title">Opens with what the first version got wrong</span></div>
            </div>
            <div className="s-stack">
              <span className="caption muted">Slides in Fieldnote&apos;s colours</span>
              <div className="s-row" style={{ gap: 10, flexWrap: "nowrap" }} role="img" aria-label="Two slides in dark green and cream: a cover reading 'Friday afternoons, given back.' and a number slide reading '40s to tag a 45-minute interview'.">
                <div className="fn-slide fn-dark" style={{ width: 150, height: 188, padding: 14, fontSize: 14 }}><div className="fn-top"><span>FIELDNOTE</span><span>1/5</span></div><div style={{ fontWeight: 800, fontSize: 20, lineHeight: 1.02 }}>Friday afternoons, <span className="fn-lime">given back.</span></div><div className="fn-foot">fieldnote.app</div></div>
                <div className="fn-slide fn-light" style={{ width: 150, height: 188, padding: 14, fontSize: 14 }}><div className="fn-top"><span>FIELDNOTE</span><span>2/5</span></div><div><div style={{ fontWeight: 800, fontSize: 46, lineHeight: 0.9 }}>40s</div><div style={{ fontSize: 11, marginTop: 6 }}>to tag a 45-minute interview</div></div><div className="fn-foot">fieldnote.app</div></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="l-band l-section" aria-labelledby="ai-title">
        <div className="l-in l-two">
          <div className="s-stack" style={{ gap: 18 }}>
            <h2 id="ai-title" className="l-h2">Why it doesn&apos;t read like AI.</h2>
            <p className="ui-body muted">Since 30 July 2026 LinkedIn lets readers mark a post &ldquo;Seems like AI slop&rdquo;, and counts those marks among its signals for showing a post to fewer people. Generic text now costs reach.</p>
            <ul className="ui-body" style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 10 }}>
              <li>Every fact comes from your answers or your site, and Kely shows which.</li>
              <li>Kely cuts stock phrases before you see the draft.</li>
              <li>You choose the version and you edit it. Nothing is posted for you.</li>
            </ul>
          </div>
          <div className="s-sheet s-stack" style={{ gap: 14 }}>
            <p className="post-text">This week that job got shorter. A 45-minute call is now tagged in about <span className="k-fact">40 seconds</span><span className="k-fn">2</span>.</p>
            <div className="k-source"><b>2 · Your answer 2</b><q>About 40 seconds for a 45-minute call.</q></div>
            <p className="ui-small muted">Each source sits next to the post, so you can see where every claim came from.</p>
          </div>
        </div>
      </section>

      <section className="l-band" style={{ paddingBottom: 72 }} aria-labelledby="who-title">
        <div className="l-in l-two" style={{ gap: 20 }}>
          <div className="l-card" style={{ gap: 12 }}>
            <h2 id="who-title" className="s-section-title">Made for one product at a time.</h2>
            <p className="ui-body muted">One brand per account: your site, your voice, your colours, set once and used for every post.</p>
          </div>
          <div className="l-card" style={{ gap: 12 }}>
            <h2 className="s-section-title">Writing for several clients?</h2>
            <p className="ui-body muted">Several brands in one account come later. For now, each client needs its own account.</p>
          </div>
        </div>
      </section>

      <section className="l-band" style={{ paddingBottom: 72 }} aria-labelledby="faq-title">
        <div className="l-in s-stack" style={{ gap: 22 }}>
          <h2 id="faq-title" className="l-h2">Questions</h2>
          <div className="l-faq">
            <div><h3>What does Kely keep from my site?</h3><p>Facts with the sentence they came from, your colours, logo and pictures. You see all of it before the first post, and you can remove any of it.</p></div>
            <div><h3>Which formats?</h3><p>LinkedIn posts with a PDF carousel, and Instagram carousels at 1080×1350. Up to six slides.</p></div>
            <div><h3>Do I need a designer?</h3><p>No. Kely sets the slides in your brand&apos;s colours and type. You can change any slide&apos;s text.</p></div>
            <div><h3>Which languages?</h3><p>Posts in English, Russian and German. The app itself is in English.</p></div>
          </div>
        </div>
      </section>

      <section className="l-band l-cta-band" aria-label="Start">
        <div className="l-in l-cta">
          <p>Start with your site. Kely will ask the rest.</p>
          <div style={{ flex: "1 1 420px", maxWidth: 560 }}><SiteForm button="primary" /></div>
        </div>
      </section>

      <footer className="l-band l-footer">
        <div className="l-in s-row is-between">
          <Wordmark href="/" size={24} />
          <Link className="k-link" href="/studio/sign-in">Sign in</Link>
        </div>
      </footer>
    </div>
  );
}
