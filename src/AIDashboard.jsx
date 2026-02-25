import { useState, useEffect, useMemo, useCallback } from "react";

/*
 * ============================================================================
 * AI EQUITY DISRUPTION FRAMEWORK — Live Dashboard
 * ============================================================================
 * Connected to: Supabase project "AI Equity Framework"
 * 
 * This dashboard pulls ALL data live from your Supabase database:
 *   - companies (with scores, signals, and factor breakdowns)
 *   - ai_threat_categories (the 4 disruption buckets)
 *   - screening_checklist (20-point checklist)
 *   - second_order_beneficiaries (value chain analysis)
 *   - scoring_weights (factor weights and descriptions)
 *
 * The composite_score and signal are auto-calculated by a Postgres trigger
 * whenever you INSERT or UPDATE a company row — so the dashboard always
 * shows the latest scores without any client-side calculation needed.
 * ============================================================================
 */

// --- Supabase connection config ---
const SUPABASE_URL = "https://otinwzhypuhaapykaqfn.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90aW53emh5cHVoYWFweWthcWZuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIwMzY0NzEsImV4cCI6MjA4NzYxMjQ3MX0.pxPsGgTXz3AR75NbTVhxt7kGf0PAh7Mz1Y4Vdn6g1e0";

/*
 * supaFetch — A small helper to query Supabase's REST API directly.
 * We don't need the full @supabase/supabase-js SDK here because
 * we're only doing simple SELECT queries via the PostgREST API.
 * 
 * How it works:
 *   - Supabase exposes a REST API at /rest/v1/{table_name}
 *   - We pass the anon key in the headers for authentication
 *   - The "query" parameter lets us filter/sort using PostgREST syntax
 *     e.g., "?order=composite_score.desc" sorts by score descending
 */
async function supaFetch(table, query = "") {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
  });
  if (!res.ok) throw new Error(`Supabase fetch failed: ${res.statusText}`);
  return res.json();
}

// ============================================================================
// STYLE CONSTANTS — "Dark terminal luxury" color system
// ============================================================================
const C = {
  bg: "#030712",
  surface: "#0a1120",
  surfaceHover: "#111b2e",
  border: "#1a2540",
  borderActive: "#2a3a5c",
  text: "#e8edf5",
  textMuted: "#6b7a94",
  textDim: "#3d4f6b",
  red: "#f43f5e",
  redBg: "#1a0a10",
  amber: "#f59e0b",
  amberBg: "#1a1508",
  green: "#10b981",
  greenBg: "#061a14",
  indigo: "#818cf8",
  indigoBg: "#0c0e1f",
};

// ============================================================================
// REUSABLE COMPONENTS
// ============================================================================

const ScoreBar = ({ value, color = C.indigo }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
    <div style={{ flex: 1, height: 5, background: C.border, borderRadius: 3, overflow: "hidden" }}>
      <div style={{
        width: `${(value / 10) * 100}%`, height: "100%",
        background: color, borderRadius: 3,
        transition: "width 0.5s cubic-bezier(0.16, 1, 0.3, 1)",
      }} />
    </div>
    <span style={{ fontSize: 11, fontWeight: 600, color: C.textMuted, minWidth: 18, textAlign: "right", fontFamily: "var(--mono)" }}>{value}</span>
  </div>
);

const SignalBadge = ({ signal }) => {
  const map = {
    SHORT: { color: C.red, bg: C.redBg },
    NEUTRAL: { color: C.amber, bg: C.amberBg },
    LONG: { color: C.green, bg: C.greenBg },
  };
  const s = map[signal] || map.NEUTRAL;
  return (
    <span style={{
      padding: "3px 10px", borderRadius: 4, fontSize: 10, fontWeight: 700,
      letterSpacing: "0.06em", background: s.bg, color: s.color,
      border: `1px solid ${s.color}25`, fontFamily: "var(--mono)",
    }}>
      {signal}
    </span>
  );
};

const CategoryPill = ({ label, color }) => (
  <span style={{
    padding: "3px 10px", borderRadius: 4, fontSize: 9, fontWeight: 600,
    letterSpacing: "0.04em", background: `${color}12`, color: color,
    border: `1px solid ${color}20`, textTransform: "uppercase",
  }}>
    {label}
  </span>
);

const StatCard = ({ label, value, color, sub }) => (
  <div style={{
    background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8,
    padding: "18px 20px", display: "flex", flexDirection: "column", gap: 4,
  }}>
    <span style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.12em" }}>{label}</span>
    <span style={{ fontSize: 30, fontWeight: 800, color, fontFamily: "var(--mono)", letterSpacing: "-0.03em", lineHeight: 1 }}>{value}</span>
    {sub && <span style={{ fontSize: 11, color: C.textMuted, marginTop: 2 }}>{sub}</span>}
  </div>
);

const LoadingSpinner = () => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 80, gap: 16 }}>
    <div style={{
      width: 32, height: 32, border: `3px solid ${C.border}`,
      borderTopColor: C.indigo, borderRadius: "50%",
      animation: "spin 0.8s linear infinite",
    }} />
    <span style={{ fontSize: 12, color: C.textMuted, letterSpacing: "0.05em" }}>Loading from Supabase...</span>
  </div>
);

// ============================================================================
// COMPANY DETAIL CARD
// ============================================================================

const CompanyCard = ({ company, categories, weights, isExpanded, onToggle }) => {
  const cat = categories[company.ai_threat_category];
  const signalMap = { SHORT: C.red, NEUTRAL: C.amber, LONG: C.green };
  const scoreColor = signalMap[company.signal] || C.textMuted;

  const factorKeys = [
    "ai_substitution_probability", "gross_margin_durability",
    "labor_intensity_vs_automation", "switching_costs",
    "data_moat_strength", "ai_leverage_potential",
    "revenue_concentration_risk", "capex_intensity",
    "regulatory_risk", "customer_concentration",
  ];

  const weightMap = {};
  (weights || []).forEach(w => { weightMap[w.factor] = w; });

  return (
    <div
      onClick={onToggle}
      style={{
        background: C.surface,
        border: `1px solid ${isExpanded ? `${scoreColor}30` : C.border}`,
        borderRadius: 8, padding: "14px 20px", cursor: "pointer",
        transition: "all 0.2s ease", marginBottom: 6,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: C.text, fontFamily: "var(--mono)", letterSpacing: "-0.01em" }}>{company.ticker}</span>
          <span style={{ fontSize: 12, color: C.textMuted }}>{company.name}</span>
          {cat && <CategoryPill label={cat.label} color={cat.color} />}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontSize: 20, fontWeight: 800, color: scoreColor, fontFamily: "var(--mono)" }}>
            {Number(company.composite_score).toFixed(2)}
          </span>
          <SignalBadge signal={company.signal} />
          <span style={{
            color: C.textDim, fontSize: 13,
            transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.2s",
          }}>▼</span>
        </div>
      </div>

      {isExpanded && (
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.border}` }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 3 }}>Sector</div>
              <div style={{ fontSize: 12, color: C.textMuted }}>{company.sector}</div>
            </div>
            <div>
              <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 3 }}>Market Cap</div>
              <div style={{ fontSize: 12, color: C.textMuted, fontFamily: "var(--mono)" }}>
                {company.market_cap_b >= 1 ? `$${Number(company.market_cap_b).toFixed(0)}B` : `$${(company.market_cap_b * 1000).toFixed(0)}M`}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 3 }}>Category</div>
              <div style={{ fontSize: 12, color: cat?.color || C.textMuted }}>{cat?.label || company.ai_threat_category}</div>
            </div>
          </div>

          {company.thesis && (
            <>
              <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>Investment Thesis</div>
              <p style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.65, margin: "0 0 18px 0" }}>{company.thesis}</p>
            </>
          )}

          <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>Factor Breakdown</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 16px" }}>
            {factorKeys.map(key => {
              const w = weightMap[key];
              const isRisk = w?.is_risk_factor;
              return (
                <div key={key} style={{ padding: "5px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 3 }}>
                    <span style={{ fontSize: 10, color: isRisk ? `${C.red}bb` : `${C.green}bb` }}>
                      {isRisk ? "⚠ " : "✦ "}{w?.label || key}
                    </span>
                    <span style={{ fontSize: 9, color: C.textDim, fontFamily: "var(--mono)" }}>
                      {w ? `${(Number(w.weight) * 100).toFixed(0)}%` : ""}
                    </span>
                  </div>
                  <ScoreBar value={company[key]} color={isRisk ? C.red : C.green} />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MAIN DASHBOARD
// ============================================================================

export default function AIDashboard() {
  const [companies, setCompanies] = useState([]);
  const [categories, setCategories] = useState({});
  const [checklist, setChecklist] = useState([]);
  const [beneficiaries, setBeneficiaries] = useState([]);
  const [weights, setWeights] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activeTab, setActiveTab] = useState("overview");
  const [expandedTicker, setExpandedTicker] = useState(null);
  const [filterSignal, setFilterSignal] = useState("ALL");
  const [filterCategory, setFilterCategory] = useState("ALL");
  const [checklistStates, setChecklistStates] = useState({});
  const [addModalOpen, setAddModalOpen] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [comp, cats, check, bene, wts] = await Promise.all([
        supaFetch("companies", "?order=composite_score.desc"),
        supaFetch("ai_threat_categories"),
        supaFetch("screening_checklist", "?order=id.asc"),
        supaFetch("second_order_beneficiaries", "?order=sector.asc"),
        supaFetch("scoring_weights"),
      ]);
      setCompanies(comp);
      const catMap = {};
      cats.forEach(c => { catMap[c.id] = c; });
      setCategories(catMap);
      setChecklist(check);
      setBeneficiaries(bene);
      setWeights(wts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const shorts = useMemo(() => companies.filter(c => c.signal === "SHORT"), [companies]);
  const longs = useMemo(() => companies.filter(c => c.signal === "LONG"), [companies]);
  const neutrals = useMemo(() => companies.filter(c => c.signal === "NEUTRAL"), [companies]);

  const filtered = useMemo(() =>
    companies.filter(c =>
      (filterSignal === "ALL" || c.signal === filterSignal) &&
      (filterCategory === "ALL" || c.ai_threat_category === filterCategory)
    ),
    [companies, filterSignal, filterCategory]
  );

  const checklistGroups = useMemo(() => {
    const groups = {};
    checklist.forEach(item => {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    });
    return groups;
  }, [checklist]);

  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "screener", label: "Screener" },
    { id: "categories", label: "AI Threat Map" },
    { id: "secondorder", label: "Value Chain" },
    { id: "checklist", label: "Checklist" },
    { id: "weights", label: "Methodology" },
  ];

  // ========== ADD COMPANY MODAL — AI-POWERED AUTO-SCORING ==========
  /*
   * How this works:
   * 1. You type a ticker (e.g., "AAPL")
   * 2. Click "Research with AI" — this calls the Anthropic API with web search
   * 3. Claude researches the company in real-time and returns:
   *    - Company name, sector, market cap
   *    - AI threat category
   *    - All 10 factor scores with reasoning
   *    - An investment thesis
   * 4. You review the AI-generated scores (adjust sliders if you disagree)
   * 5. Click "Save to Dashboard" to insert into Supabase
   *
   * The AI prompt is specifically designed to score companies through
   * the lens of AI disruption risk and opportunity — not generic analysis.
   */
  const AddCompanyForm = () => {
    const [tickerInput, setTickerInput] = useState("");
    const [form, setForm] = useState({
      ticker: "", name: "", sector: "", market_cap_b: "",
      ai_threat_category: "HIGH_DISRUPTION", thesis: "",
      ai_substitution_probability: 5, revenue_concentration_risk: 5,
      labor_intensity_vs_automation: 5, customer_concentration: 5,
      regulatory_risk: 5, capex_intensity: 5,
      gross_margin_durability: 5, switching_costs: 5,
      data_moat_strength: 5, ai_leverage_potential: 5,
    });
    const [researching, setResearching] = useState(false);
    const [researched, setResearched] = useState(false);
    const [aiReasoning, setAiReasoning] = useState({});
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState(null);
    const [statusMsg, setStatusMsg] = useState("");

    /*
     * handleAIResearch — Calls the Anthropic API to auto-score a company.
     * Uses web_search tool so Claude can look up real-time financials,
     * business model details, and competitive dynamics.
     */
    const handleAIResearch = async () => {
      if (!tickerInput.trim()) {
        setSubmitError("Enter a ticker symbol first.");
        return;
      }
      setResearching(true);
      setSubmitError(null);
      setStatusMsg("Researching " + tickerInput.toUpperCase() + " with AI + web search...");

      /* 
       * This is the prompt that tells Claude exactly how to analyze the company.
       * It's structured to return JSON so we can parse it programmatically.
       * The scoring criteria match our framework's 10 factors exactly.
       */
      const analysisPrompt = `You are a hedge-fund equity research analyst specializing in AI disruption analysis.

Research the public company with ticker "${tickerInput.toUpperCase()}" and score it on the following 10 factors for AI disruption risk and opportunity. Use web search to find current information about the company's business model, financials, competitive position, and AI exposure.

SCORING FACTORS (each 1-10):

RISK FACTORS (higher = MORE risk/vulnerability):
1. ai_substitution_probability: Can AI/LLMs replace their core product or service? (1=impossible to replace, 10=easily replaced by AI)
2. revenue_concentration_risk: Is revenue concentrated in segments vulnerable to AI disruption? (1=highly diversified, 10=concentrated in vulnerable area)
3. labor_intensity_vs_automation: How labor-heavy is the cost structure? (1=very asset-light/automated, 10=extremely labor-dependent)
4. customer_concentration: Are they dependent on a few large customers? (1=thousands of diversified customers, 10=top 3 clients are >50% revenue)
5. regulatory_risk: Does regulation hurt or protect them in the AI era? (1=regulation is a strong moat, 10=regulation is a major risk)
6. capex_intensity: How capital-intensive is the business? (1=very asset-light, 10=massive ongoing capex requirements)

STRENGTH FACTORS (higher = STRONGER/better):
7. gross_margin_durability: How defensible are their margins? (1=thin/eroding margins, 10=very durable high margins)
8. switching_costs: How hard is it for customers to leave? (1=trivial to switch, 10=deeply embedded/years to replace)
9. data_moat_strength: Do they have proprietary, hard-to-replicate data? (1=no data advantage, 10=massive compounding data moat)
10. ai_leverage_potential: Can they USE AI to become more valuable? (1=AI doesn't help them, 10=AI massively amplifies their business)

Also determine:
- Company full name
- Sector/industry
- Approximate market cap in billions USD
- AI threat category: one of HIGH_DISRUPTION, MODERATE_AUGMENTATION, AI_PRODUCTIVITY_WINNERS, or AI_INFRASTRUCTURE
- A 2-3 sentence investment thesis focused on AI disruption risk/opportunity

Respond with ONLY a JSON object, no markdown, no backticks, no preamble:
{
  "name": "Company Name",
  "sector": "Industry Sector",
  "market_cap_b": 100.0,
  "ai_threat_category": "CATEGORY_KEY",
  "thesis": "2-3 sentence thesis...",
  "scores": {
    "ai_substitution_probability": { "score": 5, "reasoning": "1 sentence why" },
    "revenue_concentration_risk": { "score": 5, "reasoning": "1 sentence why" },
    "labor_intensity_vs_automation": { "score": 5, "reasoning": "1 sentence why" },
    "customer_concentration": { "score": 5, "reasoning": "1 sentence why" },
    "regulatory_risk": { "score": 5, "reasoning": "1 sentence why" },
    "capex_intensity": { "score": 5, "reasoning": "1 sentence why" },
    "gross_margin_durability": { "score": 5, "reasoning": "1 sentence why" },
    "switching_costs": { "score": 5, "reasoning": "1 sentence why" },
    "data_moat_strength": { "score": 5, "reasoning": "1 sentence why" },
    "ai_leverage_potential": { "score": 5, "reasoning": "1 sentence why" }
  }
}`;

      try {
        /*
         * Call the Anthropic API with web_search enabled.
         * Claude will search the web for real-time info about the company,
         * then analyze it through our AI disruption framework lens.
         */
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "claude-sonnet-4-20250514",
            max_tokens: 1000,
            tools: [{ type: "web_search_20250305", name: "web_search" }],
            messages: [{ role: "user", content: analysisPrompt }],
          }),
        });

        const data = await response.json();

        /* 
         * Extract the text response from Claude's content blocks.
         * The response may contain multiple blocks (text + tool_use for web search),
         * so we filter for text blocks and join them.
         */
        const textContent = data.content
          ?.filter(block => block.type === "text")
          ?.map(block => block.text)
          ?.join("") || "";

        /* Clean up and parse the JSON response */
        const cleaned = textContent.replace(/```json|```/g, "").trim();
        const parsed = JSON.parse(cleaned);

        /* Populate the form with AI-generated data */
        const reasoning = {};
        const newForm = {
          ticker: tickerInput.toUpperCase(),
          name: parsed.name || "",
          sector: parsed.sector || "",
          market_cap_b: parsed.market_cap_b || "",
          ai_threat_category: parsed.ai_threat_category || "HIGH_DISRUPTION",
          thesis: parsed.thesis || "",
        };

        /* Extract each factor's score and reasoning */
        Object.entries(parsed.scores || {}).forEach(([key, val]) => {
          const score = Math.max(1, Math.min(10, val.score || 5));
          newForm[key] = score;
          reasoning[key] = val.reasoning || "";
        });

        setForm(prev => ({ ...prev, ...newForm }));
        setAiReasoning(reasoning);
        setResearched(true);
        setStatusMsg("");
      } catch (err) {
        setSubmitError("AI research failed: " + err.message + ". You can still fill in scores manually.");
        setStatusMsg("");
      } finally {
        setResearching(false);
      }
    };

    /* handleSubmit — Save the (AI-generated or manually adjusted) scores to Supabase */
    const handleSubmit = async () => {
      if (!form.ticker || !form.name || !form.sector) {
        setSubmitError("Ticker, name, and sector are required.");
        return;
      }
      setSubmitting(true);
      setSubmitError(null);
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/companies`, {
          method: "POST",
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            ...form,
            ticker: form.ticker.toUpperCase(),
            market_cap_b: form.market_cap_b ? Number(form.market_cap_b) : null,
          }),
        });
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.message || "Insert failed");
        }
        await fetchAll();
        setAddModalOpen(false);
      } catch (err) {
        setSubmitError(err.message);
      } finally {
        setSubmitting(false);
      }
    };

    const factorFields = [
      { key: "ai_substitution_probability", label: "AI Substitution Risk", risk: true },
      { key: "gross_margin_durability", label: "Margin Durability", risk: false },
      { key: "labor_intensity_vs_automation", label: "Labor Intensity", risk: true },
      { key: "switching_costs", label: "Switching Costs", risk: false },
      { key: "data_moat_strength", label: "Data Moat", risk: false },
      { key: "ai_leverage_potential", label: "AI Leverage", risk: false },
      { key: "revenue_concentration_risk", label: "Revenue Concentration", risk: true },
      { key: "capex_intensity", label: "Capex Intensity", risk: true },
      { key: "regulatory_risk", label: "Regulatory Risk", risk: true },
      { key: "customer_concentration", label: "Customer Concentration", risk: true },
    ];

    const inputStyle = {
      width: "100%", padding: "8px 12px", fontSize: 13,
      background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6,
      color: C.text, fontFamily: "var(--mono)", outline: "none",
      boxSizing: "border-box",
    };

    return (
      <div style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
      }} onClick={() => setAddModalOpen(false)}>
        <div onClick={e => e.stopPropagation()} style={{
          background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12,
          padding: 28, width: 620, maxHeight: "88vh", overflowY: "auto",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: C.text }}>
              {researched ? "Review AI Analysis" : "Add Company to Screen"}
            </h3>
            <button onClick={() => setAddModalOpen(false)} style={{ background: "none", border: "none", color: C.textDim, fontSize: 18, cursor: "pointer" }}>✕</button>
          </div>

          {/* ===== STEP 1: Enter ticker and run AI research ===== */}
          {!researched && (
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 10, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>
                Step 1 — Enter Ticker
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <input
                  style={{ ...inputStyle, flex: 1, fontSize: 16, padding: "12px 16px", textTransform: "uppercase" }}
                  value={tickerInput}
                  onChange={e => setTickerInput(e.target.value.toUpperCase())}
                  placeholder="AAPL"
                  onKeyDown={e => e.key === "Enter" && !researching && handleAIResearch()}
                  disabled={researching}
                />
                <button
                  onClick={handleAIResearch}
                  disabled={researching || !tickerInput.trim()}
                  style={{
                    padding: "12px 24px", fontSize: 12, fontWeight: 700,
                    background: researching ? C.border : `linear-gradient(135deg, ${C.indigo}, #a78bfa)`,
                    color: "#fff", border: "none", borderRadius: 6,
                    cursor: researching ? "wait" : "pointer",
                    opacity: !tickerInput.trim() ? 0.4 : 1,
                    fontFamily: "var(--mono)", letterSpacing: "0.03em",
                    whiteSpace: "nowrap", minWidth: 180,
                  }}
                >
                  {researching ? "⟳ Researching..." : "⚡ Research with AI"}
                </button>
              </div>

              {/* Status/loading message */}
              {statusMsg && (
                <div style={{
                  marginTop: 12, padding: "12px 16px", borderRadius: 6,
                  background: `${C.indigo}10`, border: `1px solid ${C.indigo}20`,
                  display: "flex", alignItems: "center", gap: 10,
                }}>
                  <div style={{
                    width: 14, height: 14, border: `2px solid ${C.indigo}44`,
                    borderTopColor: C.indigo, borderRadius: "50%",
                    animation: "spin 0.8s linear infinite",
                  }} />
                  <span style={{ fontSize: 12, color: C.indigo }}>{statusMsg}</span>
                </div>
              )}

              <p style={{ fontSize: 11, color: C.textDim, marginTop: 12, lineHeight: 1.6 }}>
                Claude will search the web for real-time data on this company, analyze its business model, 
                and score all 10 factors through the AI disruption lens. You can adjust any scores before saving.
              </p>
            </div>
          )}

          {/* ===== STEP 2: Review AI-generated analysis ===== */}
          {researched && (
            <>
              {/* Company info (auto-filled, editable) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>Ticker</label>
                  <input style={inputStyle} value={form.ticker} onChange={e => setForm(p => ({ ...p, ticker: e.target.value }))} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>Company Name</label>
                  <input style={inputStyle} value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr", gap: 10, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>Sector</label>
                  <input style={inputStyle} value={form.sector} onChange={e => setForm(p => ({ ...p, sector: e.target.value }))} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>Mkt Cap ($B)</label>
                  <input style={inputStyle} type="number" value={form.market_cap_b} onChange={e => setForm(p => ({ ...p, market_cap_b: e.target.value }))} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>AI Category</label>
                  <select style={{ ...inputStyle, cursor: "pointer" }} value={form.ai_threat_category} onChange={e => setForm(p => ({ ...p, ai_threat_category: e.target.value }))}>
                    {Object.entries(categories).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </div>
              </div>

              {/* Thesis */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 10, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>AI-Generated Thesis</label>
                <textarea
                  style={{ ...inputStyle, height: 56, resize: "vertical", fontFamily: "var(--body)" }}
                  value={form.thesis}
                  onChange={e => setForm(p => ({ ...p, thesis: e.target.value }))}
                />
              </div>

              {/* Factor scores with AI reasoning */}
              <div style={{
                fontSize: 10, fontWeight: 600, color: C.textDim, textTransform: "uppercase",
                letterSpacing: "0.1em", marginBottom: 10,
                display: "flex", justifyContent: "space-between", alignItems: "center",
              }}>
                <span>AI-Scored Factors — Adjust if you disagree</span>
                <span style={{ color: C.indigo, fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>⚡ powered by Claude</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 16px", marginBottom: 20 }}>
                {factorFields.map(f => (
                  <div key={f.key} style={{
                    padding: "8px 10px", borderRadius: 6,
                    background: C.bg, border: `1px solid ${C.border}`,
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 2 }}>
                      <span style={{ fontSize: 10, color: f.risk ? `${C.red}bb` : `${C.green}bb` }}>
                        {f.risk ? "⚠ " : "✦ "}{f.label}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 800, color: C.text, fontFamily: "var(--mono)" }}>{form[f.key]}</span>
                    </div>
                    <input type="range" min={1} max={10} value={form[f.key]}
                      onChange={e => setForm(p => ({ ...p, [f.key]: Number(e.target.value) }))}
                      style={{ width: "100%", accentColor: f.risk ? C.red : C.green }}
                    />
                    {/* Show AI's reasoning for this score */}
                    {aiReasoning[f.key] && (
                      <div style={{ fontSize: 10, color: C.textMuted, marginTop: 4, lineHeight: 1.45, fontStyle: "italic" }}>
                        {aiReasoning[f.key]}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {submitError && <div style={{ fontSize: 12, color: C.red, marginBottom: 12, padding: "8px 12px", background: C.redBg, borderRadius: 6 }}>{submitError}</div>}

          {/* Save button — only shown after AI research completes */}
          {researched && (
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => { setResearched(false); setTickerInput(""); setAiReasoning({}); }} style={{
                padding: "12px 20px", fontSize: 12, fontWeight: 600,
                background: "transparent", color: C.textMuted,
                border: `1px solid ${C.border}`, borderRadius: 8, cursor: "pointer",
                fontFamily: "var(--mono)",
              }}>
                ← Research Another
              </button>
              <button onClick={handleSubmit} disabled={submitting} style={{
                flex: 1, padding: "12px", fontSize: 13, fontWeight: 700,
                background: C.green, color: "#fff", border: "none", borderRadius: 8,
                cursor: submitting ? "wait" : "pointer", opacity: submitting ? 0.6 : 1,
                letterSpacing: "0.03em", fontFamily: "var(--mono)",
              }}>
                {submitting ? "Saving to Supabase..." : "✓ Save to Dashboard"}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ========== MAIN RENDER ==========
  return (
    <div style={{
      "--mono": "'JetBrains Mono', 'SF Mono', 'Fira Code', monospace",
      "--body": "'Instrument Sans', 'DM Sans', system-ui, sans-serif",
      minHeight: "100vh", background: C.bg, color: C.text,
      fontFamily: "var(--body)",
    }}>
      <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700;800&family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        input[type="range"] { height: 4px; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: ${C.bg}; }
        ::-webkit-scrollbar-thumb { background: ${C.border}; border-radius: 3px; }
      `}</style>

      {addModalOpen && <AddCompanyForm />}

      {/* HEADER */}
      <div style={{ background: `linear-gradient(180deg, ${C.surface} 0%, ${C.bg} 100%)`, borderBottom: `1px solid ${C.border}`, padding: "22px 32px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 3 }}>
              <div style={{ width: 7, height: 7, borderRadius: "50%", background: error ? C.red : C.green, boxShadow: `0 0 10px ${error ? C.red : C.green}44` }} />
              <span style={{ fontSize: 9, fontWeight: 700, color: error ? C.red : C.green, textTransform: "uppercase", letterSpacing: "0.14em", fontFamily: "var(--mono)" }}>
                {error ? "Connection Error" : "Live · Supabase"}
              </span>
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 800, margin: "0 0 2px", letterSpacing: "-0.03em", color: C.text }}>
              AI Equity Disruption Framework
            </h1>
            <p style={{ fontSize: 12, color: C.textDim, margin: 0 }}>Systematic scoring for AI disruption risk & opportunity</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {[
              { label: "Short", count: shorts.length, color: C.red },
              { label: "Neutral", count: neutrals.length, color: C.amber },
              { label: "Long", count: longs.length, color: C.green },
            ].map(s => (
              <div key={s.label} style={{ textAlign: "center" }}>
                <div style={{ fontSize: 8, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.12em" }}>{s.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: s.color, fontFamily: "var(--mono)", lineHeight: 1.2 }}>{s.count}</div>
              </div>
            ))}
            <button onClick={() => setAddModalOpen(true)} style={{
              padding: "8px 16px", fontSize: 11, fontWeight: 700,
              background: C.indigo, color: "#fff", border: "none",
              borderRadius: 6, cursor: "pointer", fontFamily: "var(--mono)",
              letterSpacing: "0.03em", marginLeft: 8,
            }}>
              + Add Company
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 2, marginTop: 18 }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
              padding: "10px 18px", fontSize: 11, fontWeight: 600,
              color: activeTab === t.id ? C.text : C.textDim,
              background: activeTab === t.id ? C.border : "transparent",
              border: "none", borderRadius: "6px 6px 0 0", cursor: "pointer",
              letterSpacing: "0.02em", transition: "all 0.15s",
            }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* CONTENT */}
      <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto", animation: "fadeIn 0.3s ease" }}>
        {loading ? <LoadingSpinner /> : error ? (
          <div style={{ padding: 40, textAlign: "center" }}>
            <div style={{ fontSize: 14, color: C.red, marginBottom: 12 }}>Failed to load: {error}</div>
            <button onClick={fetchAll} style={{ padding: "8px 20px", fontSize: 12, background: C.surface, color: C.text, border: `1px solid ${C.border}`, borderRadius: 6, cursor: "pointer" }}>Retry</button>
          </div>
        ) : (
          <>
            {/* OVERVIEW */}
            {activeTab === "overview" && (
              <div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 28 }}>
                  <StatCard label="Total Screened" value={companies.length} color={C.text} sub="companies in database" />
                  <StatCard label="Short Candidates" value={shorts.length} color={C.red} sub="composite < 4.0" />
                  <StatCard label="Neutral / Watch" value={neutrals.length} color={C.amber} sub="score 4.0 – 6.5" />
                  <StatCard label="Long Compounders" value={longs.length} color={C.green} sub="composite > 6.5" />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 28 }}>
                  {[
                    { label: "Short Candidates", items: shorts, color: C.red, desc: "Structural risk from AI disruption. Declining pricing power, low switching costs." },
                    { label: "Watch / Neutral", items: neutrals, color: C.amber, desc: "Mixed signals — risks offset by opportunities. Deeper analysis needed." },
                    { label: "Long Compounders", items: longs, color: C.green, desc: "Durable moats that deepen with AI. Data effects, platform integration." },
                  ].map(bucket => (
                    <div key={bucket.label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 18 }}>
                      <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 }}>{bucket.label}</div>
                      {bucket.items.length === 0 ? (
                        <div style={{ fontSize: 12, color: C.textDim, padding: "12px 0" }}>None in current screen</div>
                      ) : bucket.items.map(c => (
                        <div key={c.ticker} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: `1px solid ${C.border}22` }}>
                          <div>
                            <span style={{ fontSize: 13, fontWeight: 700, color: bucket.color, fontFamily: "var(--mono)" }}>{c.ticker}</span>
                            <span style={{ fontSize: 11, color: C.textMuted, marginLeft: 8 }}>{c.name}</span>
                          </div>
                          <span style={{ fontSize: 15, fontWeight: 800, color: bucket.color, fontFamily: "var(--mono)" }}>{Number(c.composite_score).toFixed(2)}</span>
                        </div>
                      ))}
                      <p style={{ fontSize: 10, color: C.textDim, marginTop: 12, marginBottom: 0, lineHeight: 1.5 }}>{bucket.desc}</p>
                    </div>
                  ))}
                </div>

                <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 18, marginBottom: 20 }}>
                  <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 }}>Score Distribution</div>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 110, padding: "0 4px" }}>
                    {companies.map(c => {
                      const sColor = { SHORT: C.red, NEUTRAL: C.amber, LONG: C.green }[c.signal] || C.textDim;
                      return (
                        <div key={c.ticker} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                          <span style={{ fontSize: 9, fontWeight: 700, color: sColor, fontFamily: "var(--mono)" }}>{Number(c.composite_score).toFixed(1)}</span>
                          <div style={{
                            width: "100%", background: `${sColor}cc`, borderRadius: "3px 3px 0 0",
                            height: `${(Number(c.composite_score) / 10) * 95}px`, minHeight: 4,
                            transition: "height 0.5s cubic-bezier(0.16, 1, 0.3, 1)",
                          }} />
                          <span style={{ fontSize: 8, color: C.textDim, fontWeight: 600, fontFamily: "var(--mono)" }}>{c.ticker}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
                    <span style={{ fontSize: 9, color: C.red }}>◼ SHORT (&lt;4.0)</span>
                    <span style={{ fontSize: 9, color: C.amber }}>◼ NEUTRAL (4.0–6.5)</span>
                    <span style={{ fontSize: 9, color: C.green }}>◼ LONG (&gt;6.5)</span>
                  </div>
                </div>

                <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14 }}>
                  <p style={{ fontSize: 10, color: C.textDim, margin: 0, lineHeight: 1.6 }}>
                    ⚠️ <span style={{ color: C.textMuted }}>Disclaimer:</span> Analytical framework for research only. Not financial advice. Always perform independent due diligence.
                  </p>
                </div>
              </div>
            )}

            {/* SCREENER */}
            {activeTab === "screener" && (
              <div>
                <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
                  {["ALL", "SHORT", "NEUTRAL", "LONG"].map(s => (
                    <button key={s} onClick={() => setFilterSignal(s)} style={{
                      padding: "5px 14px", fontSize: 10, fontWeight: 600,
                      color: filterSignal === s ? C.text : C.textDim,
                      background: filterSignal === s ? C.border : "transparent",
                      border: `1px solid ${filterSignal === s ? C.borderActive : C.border}`,
                      borderRadius: 5, cursor: "pointer", fontFamily: "var(--mono)",
                    }}>{s}</button>
                  ))}
                  <div style={{ width: 1, background: C.border, margin: "0 4px" }} />
                  {["ALL", ...Object.keys(categories)].map(cat => (
                    <button key={cat} onClick={() => setFilterCategory(cat)} style={{
                      padding: "5px 12px", fontSize: 9, fontWeight: 600,
                      color: filterCategory === cat ? C.text : C.textDim,
                      background: filterCategory === cat ? C.border : "transparent",
                      border: `1px solid ${filterCategory === cat ? C.borderActive : C.border}`,
                      borderRadius: 5, cursor: "pointer",
                    }}>{cat === "ALL" ? "All Categories" : categories[cat]?.label || cat}</button>
                  ))}
                </div>
                <div style={{ fontSize: 10, color: C.textDim, marginBottom: 10 }}>{filtered.length} of {companies.length} companies · Click to expand</div>
                {filtered.map(c => (
                  <CompanyCard key={c.ticker} company={c} categories={categories} weights={weights}
                    isExpanded={expandedTicker === c.ticker}
                    onToggle={() => setExpandedTicker(expandedTicker === c.ticker ? null : c.ticker)}
                  />
                ))}
              </div>
            )}

            {/* AI THREAT MAP */}
            {activeTab === "categories" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {Object.entries(categories).map(([key, cat]) => {
                  const catCo = companies.filter(c => c.ai_threat_category === key);
                  return (
                    <div key={key} style={{ background: C.surface, border: `1px solid ${cat.color}18`, borderRadius: 8, padding: 20 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <div style={{ width: 8, height: 8, borderRadius: 2, background: cat.color }} />
                        <span style={{ fontSize: 13, fontWeight: 700, color: cat.color }}>{cat.label}</span>
                      </div>
                      <p style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.6, marginBottom: 10 }}>{cat.description}</p>
                      <p style={{ fontSize: 10, color: C.textDim, lineHeight: 1.6, marginBottom: 14 }}>{cat.economic_logic}</p>
                      {catCo.length > 0 && (
                        <div>
                          <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>Companies</div>
                          {catCo.map(c => (
                            <div key={c.ticker} style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: `1px solid ${C.border}22` }}>
                              <span style={{ fontSize: 12, fontWeight: 600, color: C.textMuted, fontFamily: "var(--mono)" }}>{c.ticker}</span>
                              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: { SHORT: C.red, NEUTRAL: C.amber, LONG: C.green }[c.signal], fontFamily: "var(--mono)" }}>{Number(c.composite_score).toFixed(2)}</span>
                                <SignalBadge signal={c.signal} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* VALUE CHAIN */}
            {activeTab === "secondorder" && (
              <div>
                <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 }}>Second-Order AI Beneficiaries</div>
                <div style={{ display: "grid", gap: 10 }}>
                  {beneficiaries.map(b => (
                    <div key={b.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 18 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{b.sector}</span>
                        <span style={{ fontSize: 11, fontWeight: 600, color: C.indigo, fontFamily: "var(--mono)", background: `${C.indigo}10`, padding: "3px 10px", borderRadius: 4 }}>{b.tickers}</span>
                      </div>
                      <p style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.6, margin: "0 0 10px 0" }}>{b.economic_logic}</p>
                      {b.key_risk && (
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 9, fontWeight: 700, color: C.red, textTransform: "uppercase", letterSpacing: "0.08em" }}>Key Risk:</span>
                          <span style={{ fontSize: 11, color: `${C.red}bb` }}>{b.key_risk}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* CHECKLIST */}
            {activeTab === "checklist" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
                  <div>
                    <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em" }}>20-Point Screening Checklist</div>
                    <div style={{ fontSize: 11, color: C.textDim, marginTop: 3 }}>Click items to mark as reviewed</div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 700, color: C.textMuted, fontFamily: "var(--mono)" }}>
                    {Object.values(checklistStates).filter(Boolean).length}/{checklist.length}
                  </span>
                </div>
                {Object.entries(checklistGroups).map(([cat, items]) => (
                  <div key={cat} style={{ marginBottom: 22 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, marginBottom: 6, padding: "7px 12px", background: C.surface, borderRadius: 5, border: `1px solid ${C.border}` }}>{cat}</div>
                    {items.map(item => (
                      <div key={item.id}
                        onClick={() => setChecklistStates(prev => ({ ...prev, [item.id]: !prev[item.id] }))}
                        style={{
                          display: "grid", gridTemplateColumns: "26px 1fr", gap: 10,
                          padding: "10px 14px", marginBottom: 3, borderRadius: 5, cursor: "pointer",
                          background: checklistStates[item.id] ? C.surface : "transparent",
                          border: `1px solid ${checklistStates[item.id] ? C.border : "transparent"}`,
                          transition: "all 0.15s",
                        }}
                      >
                        <div style={{
                          width: 18, height: 18, borderRadius: 3, marginTop: 1,
                          border: `2px solid ${checklistStates[item.id] ? C.green : C.textDim}`,
                          background: checklistStates[item.id] ? C.green : "transparent",
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 11, color: "#fff", fontWeight: 700,
                        }}>
                          {checklistStates[item.id] && "✓"}
                        </div>
                        <div>
                          <div style={{ fontSize: 12, color: C.text, lineHeight: 1.5, marginBottom: 3 }}>
                            <span style={{ color: C.textDim, fontFamily: "var(--mono)", fontSize: 10 }}>#{item.id} </span>
                            {item.question}
                          </div>
                          <div style={{ display: "flex", gap: 14, fontSize: 10 }}>
                            <span style={{ color: `${C.red}aa` }}>● {item.red_flag}</span>
                            <span style={{ color: `${C.green}aa` }}>● {item.green_flag}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* METHODOLOGY */}
            {activeTab === "weights" && (
              <div>
                <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 22, marginBottom: 20 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 14 }}>Scoring Methodology</div>
                  <p style={{ fontSize: 12, color: C.textMuted, lineHeight: 1.7, margin: "0 0 16px 0" }}>
                    Each company is scored across 10 weighted factors on a 1–10 scale. Risk factors (⚠) are inverted so higher risk lowers the composite score. Strength factors (✦) contribute directly. A Postgres trigger auto-calculates the composite score and signal on every insert/update.
                  </p>
                  <div style={{ fontSize: 9, fontWeight: 600, color: C.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>Factor Weights</div>
                  {weights.sort((a, b) => Number(b.weight) - Number(a.weight)).map(w => (
                    <div key={w.factor} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderBottom: `1px solid ${C.border}22` }}>
                      <span style={{ fontSize: 10, color: w.is_risk_factor ? C.red : C.green, width: 10 }}>{w.is_risk_factor ? "⚠" : "✦"}</span>
                      <span style={{ fontSize: 12, color: C.textMuted, flex: 1 }}>{w.label}</span>
                      {w.description && <span style={{ fontSize: 10, color: C.textDim, flex: 1.5 }}>{w.description}</span>}
                      <div style={{ width: 160 }}>
                        <div style={{ height: 5, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                          <div style={{ width: `${(Number(w.weight) / 0.15) * 100}%`, height: "100%", background: w.is_risk_factor ? C.red : C.green, borderRadius: 3 }} />
                        </div>
                      </div>
                      <span style={{ fontSize: 13, fontWeight: 700, color: C.text, fontFamily: "var(--mono)", width: 44, textAlign: "right" }}>{(Number(w.weight) * 100).toFixed(0)}%</span>
                    </div>
                  ))}
                </div>

                <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 22 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 12 }}>Signal Thresholds</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
                    {[
                      { signal: "SHORT", range: "< 4.0", color: C.red, desc: "High structural risk from AI disruption. Declining pricing power, low switching costs, labor-heavy model." },
                      { signal: "NEUTRAL", range: "4.0 – 6.5", color: C.amber, desc: "Mixed exposure. Risks offset by opportunities. Deeper fundamental analysis needed." },
                      { signal: "LONG", range: "> 6.5", color: C.green, desc: "Strong competitive moat that deepens with AI. Data network effects, platform integration, AI monetization." },
                    ].map(t => (
                      <div key={t.signal} style={{ padding: 14, borderRadius: 8, border: `1px solid ${t.color}18` }}>
                        <div style={{ fontSize: 16, fontWeight: 800, color: t.color, fontFamily: "var(--mono)" }}>{t.signal}</div>
                        <div style={{ fontSize: 11, color: `${t.color}88`, marginBottom: 8, fontFamily: "var(--mono)" }}>{t.range}</div>
                        <p style={{ fontSize: 11, color: C.textMuted, lineHeight: 1.5, margin: 0 }}>{t.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
