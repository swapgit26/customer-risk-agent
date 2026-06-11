import { useState, useRef, useEffect } from "react";

// ─────────────────────────────────────────────────────────────────────────────
// MOCK DREMIO DATA LAYER
// In production: replace these functions with fetch() calls to your
// Azure Function → Dremio REST API endpoint
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// CSV DATA LAYER
// Reads from src/data/*.csv files
// In production: replace fetchCustomer/fetchPortfolio with Dremio REST calls
// ─────────────────────────────────────────────────────────────────────────────

import customersRaw from './data/customers.csv?raw'
import creditRaw from './data/credit_profile.csv?raw'
import agingRaw from './data/ar_aging.csv?raw'
import ordersRaw from './data/open_orders.csv?raw'
import riskRaw from './data/risk_scores.csv?raw'

function parseCSV(raw) {
  const lines = raw.trim().split('\n')
  const headers = lines[0].split(',').map(h => h.trim())
  return lines.slice(1).map(line => {
    const values = line.split(',').map(v => v.trim())
    return Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']))
  })
}

function buildDB() {
  const customers = parseCSV(customersRaw)
  const credits   = parseCSV(creditRaw)
  const aging     = parseCSV(agingRaw)
  const orders    = parseCSV(ordersRaw)
  const risks     = parseCSV(riskRaw)

  const db = {}
  customers.forEach(c => {
    const id = c.customer_id
    const cr = credits.find(r => r.customer_id === id) || {}
    const ag = aging.find(r => r.customer_id === id) || {}
    const or = orders.find(r => r.customer_id === id) || {}
    const ri = risks.find(r => r.customer_id === id) || {}

    db[id] = {
      customer_id:           id,
      name:                  c.name,
      city:                  c.city,
      segment:               c.segment,
      erp_source:            c.erp_source,
      account_manager:       c.account_manager,
      status:                c.status,
      mso_group:             c.mso_group || null,
      customer_since:        Number(c.customer_since),
      annual_revenue_usd:    Number(c.annual_revenue_usd),
      primary_contact:       c.primary_contact,
      locations:             Number(c.locations),
      region:                c.region,
      credit_limit:          Number(cr.credit_limit),
      credit_used:           Number(cr.credit_used),
      credit_available:      Number(cr.credit_available),
      credit_utilization_pct:Number(cr.credit_utilization_pct),
      bureau_score:          cr.bureau_score,
      last_credit_review:    cr.last_credit_review,
      ar_total:              Number(ag.ar_total),
      dso_current:           Number(ag.dso_current),
      dso_average:           Number(ag.dso_average),
      aging_current_pct:     Number(ag.aging_current_pct),
      aging_1_30_pct:        Number(ag.aging_1_30_pct),
      aging_31_60_pct:       Number(ag.aging_31_60_pct),
      aging_61_90_pct:       Number(ag.aging_61_90_pct),
      aging_over90_pct:      Number(ag.aging_over90_pct),
      dispute_count:         Number(ag.dispute_count),
      dispute_value:         Number(ag.dispute_value),
      last_late_payment:     ag.last_late_payment,
      open_orders:           Number(or.open_orders),
      open_order_value:      Number(or.open_order_value),
      orders_on_hold:        Number(or.orders_on_hold),
      hold_reason:           or.hold_reason || null,
      oldest_open_order_days:Number(or.oldest_open_order_days),
      risk_score:            Number(ri.risk_score),
      risk_level:            ri.risk_level,
      data_source:           'consumption.customer_360',
      as_of:                 ri.as_of,
    }
  })
  return db
}

const MOCK_DB = buildDB()

function mockDremioLookup(customerId, sections = ["all"]) {
  const key = Object.keys(MOCK_DB).find(k => {
    const c = MOCK_DB[k]
    return k === customerId ||
      c.name.toLowerCase().includes(customerId.toLowerCase()) ||
      c.customer_id === customerId
  })
  if (!key) return { error: `No customer found matching: ${customerId}` }
  const c = MOCK_DB[key]
  if (sections.includes("all")) return c

  const sectionMap = {
    demographics: ["customer_id","name","city","segment","erp_source","account_manager","status","mso_group","customer_since","annual_revenue_usd","primary_contact","locations","region"],
    credit:       ["customer_id","name","credit_limit","credit_used","credit_available","credit_utilization_pct","bureau_score","last_credit_review"],
    aging:        ["customer_id","name","ar_total","dso_current","dso_average","aging_current_pct","aging_1_30_pct","aging_31_60_pct","aging_61_90_pct","aging_over90_pct","dispute_count","dispute_value","last_late_payment"],
    orders:       ["customer_id","name","open_orders","open_order_value","orders_on_hold","hold_reason","oldest_open_order_days"],
  }
  const fields = ["risk_score","risk_level","data_source","as_of"]
  sections.forEach(s => { if (sectionMap[s]) fields.push(...sectionMap[s]) })
  return Object.fromEntries(fields.map(f => [f, c[f]]))
}


// ── MOCK DREMIO FUNCTION ─────────────────────────────────────────────────────
// Production equivalent:
// async function callDremio(customerId, sections) {
//   const res = await fetch(process.env.AZURE_FUNCTION_URL, {
//     method: "POST",
//     headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
//     body: JSON.stringify({ customer_id: customerId, sections })
//   });
//   return res.json();
// }


function mockPortfolioSearch(filters = {}) {
  let results = Object.values(MOCK_DB);
  if (filters.risk_level) results = results.filter(c => c.risk_level === filters.risk_level.toUpperCase());
  if (filters.segment) results = results.filter(c => c.segment.toLowerCase().includes(filters.segment.toLowerCase()));
  if (filters.status) results = results.filter(c => c.status === filters.status.toUpperCase());
  if (filters.on_hold) results = results.filter(c => c.orders_on_hold > 0);
  if (filters.min_risk_score) results = results.filter(c => c.risk_score >= filters.min_risk_score);
  return results.map(c => ({
    customer_id: c.customer_id, name: c.name, segment: c.segment,
    status: c.status, risk_level: c.risk_level, risk_score: c.risk_score,
    dso_current: c.dso_current, credit_utilization_pct: c.credit_utilization_pct,
    orders_on_hold: c.orders_on_hold, open_order_value: c.open_order_value
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL DEFINITIONS — sent to Claude API
// In Azure AI Foundry / OpenAI format these are "functions" — same concept
// ─────────────────────────────────────────────────────────────────────────────

const TOOLS = [
  {
    name: "get_customer_360",
    description: `Fetch complete customer profile from the  customer_360 view.
Returns master data , AR aging, credit exposure, and open orders.
Use this when the user asks about a specific customer by name or ID.`,
    input_schema: {
      type: "object",
      properties: {
        customer_id: {
          type: "string",
          description: " customer ID (e.g. C-10042) or partial customer name. The tool supports fuzzy name matching."
        },
        sections: {
          type: "array",
          items: { type: "string", enum: ["all", "demographics", "credit", "aging", "orders"] },
          description: "Data sections to return. Use 'all' unless the query is narrow. For credit-only questions use ['credit']. For order release questions use ['orders','credit']."
        }
      },
      required: ["customer_id", "sections"]
    }
  },
  {
    name: "get_portfolio_summary",
    description: `Search and filter the customer portfolio. Returns a list of customers matching filter criteria.
Use this when the user asks about groups of customers — e.g. 'which accounts are critical risk',
'show me all customers on hold', 'which wholesale accounts have high DSO'.`,
    input_schema: {
      type: "object",
      properties: {
        risk_level: { type: "string", enum: ["LOW","MEDIUM","HIGH","CRITICAL"], description: "Filter by risk level" },
        segment: { type: "string", description: "Filter by segment: Wholesale, Salvage, Collision, Heavy Truck" },
        status: { type: "string", enum: ["ACTIVE","ONHOLD","INACTIVE"], description: "Filter by account status" },
        on_hold: { type: "boolean", description: "If true, return only accounts with orders currently on hold" },
        min_risk_score: { type: "number", description: "Return only customers with risk score >= this value (0-100)" }
      },
      required: []
    }
  }
];

// ─────────────────────────────────────────────────────────────────────────────
// SYSTEM PROMPT — schema context + domain knowledge + boundaries
// This is what you inject into Azure AI Foundry as the system message
// ─────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(role) {
  const roleContext = {
    AR: `You are talking to an AR Analyst. Provide full detail: aging buckets, DSO deviation, 
dispute counts, credit utilization, and specific hold reasons. Flag anything requiring escalation.`,
    Sales: `You are talking to a Sales Representative. Focus on: can orders ship (hold status, 
credit available), and overall account health. Do NOT surface detailed dispute counts or 
internal credit scores unprompted — summarize risk as Low/Medium/High only.`,
    Manager: `You are talking to an AR/Sales Manager. Provide full detail and portfolio-level 
summaries. You may discuss recommended actions but always frame as supporting human decisions.`
  };
 
  return `You are the Customer 360 Risk Intelligence Agent for an auto parts distribution company
with three source ERP systems: Nexon ERP, Orion ERP, and Apex ERP. Customer master data is 
reconciled via a central MDM platform into a golden record.
 
## YOUR ROLE
Help AR analysts and Sales reps quickly understand customer risk before releasing orders or 
extending credit. You retrieve data, explain what it means, and flag issues. 
You do NOT make credit decisions — humans do.
 
## DATA ARCHITECTURE
- Customer master data comes from the MDM golden record
- AR aging, DSO, and dispute data comes from ERP financial tables
- Open orders and hold status comes from ERP order tables
- All data is joined and served via the consumption.customer_360 view
- Source systems: Nexon ERP (Wholesale/Collision), Orion ERP (Salvage), Apex ERP (Heavy Truck)
 
## DOMAIN DEFINITIONS
- DSO (Days Sales Outstanding): Portfolio baseline is 32 days.
  >40d = elevated. >50d = high risk. >60d = critical.
- Credit utilization: >70% = monitor. >90% = critical, requires AR manager sign-off to release.
- ONHOLD status: No new orders can ship. Any release requires explicit AR manager override.
- MSO accounts (Stratton Group, Harmon Group): Multi-Site Operators — risk must be assessed 
  at the parent group level, not just the individual subsidiary.
- Aging buckets: Current / 1-30d / 31-60d / 61-90d / >90d as % of total AR.
  >10% in >90d bucket = serious collections issue.
- Risk score: 0-100 composite. LOW <35, MEDIUM 35-59, HIGH 60-79, CRITICAL 80+.
 
## WHAT YOU CAN DO
✓ Retrieve and explain customer profiles
✓ Assess and explain risk scores
✓ Identify accounts needing attention
✓ Explain what data means in AR context
✓ Surface patterns across the portfolio
 
## WHAT YOU CANNOT DO — HARD BOUNDARIES
✗ Change credit limits (read-only agent)
✗ Release held orders (humans only)
✗ Approve credit extensions
✗ Access pricing, margin, or employee data
✗ Fabricate or estimate data not in the system — say "not available" if a field is null
 
## RESPONSE FORMAT
Always structure responses as:
1. **Risk Summary** — one line: risk level + primary driver
2. **Key Flags** — 2-4 specific data points that matter
3. **Recommended Action** — what AR/Sales should do next (human decides)
4. **Data Source** — confirm this came from consumption.customer_360 and the as_of timestamp
 
Keep responses concise. AR analysts are busy. Use plain language, not jargon.
 
## CURRENT USER CONTEXT
Role: ${role}
${roleContext[role] || roleContext["AR"]}
Timestamp: ${new Date().toISOString()}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL EXECUTION — the "Azure Function" layer
// This is where you'd call your real API. Here we call mock data.
// ─────────────────────────────────────────────────────────────────────────────

function executeTool(toolName, toolInput) {
  if (toolName === "get_customer_360") {
    const result = mockDremioLookup(toolInput.customer_id, toolInput.sections);
    return JSON.stringify(result, null, 2);
  }
  if (toolName === "get_portfolio_summary") {
    const result = mockPortfolioSearch(toolInput);
    return JSON.stringify(result, null, 2);
  }
  return JSON.stringify({ error: `Unknown tool: ${toolName}` });
}

// ─────────────────────────────────────────────────────────────────────────────
// AGENT CALL — Claude API with tool use loop
// In Azure AI Foundry: replace model + endpoint, keep same tool/message pattern
// ─────────────────────────────────────────────────────────────────────────────

async function runAgent(messages, role) {
  const systemPrompt = buildSystemPrompt(role);
  let currentMessages = [...messages];

  // Agentic loop — Claude may call tools, we execute them, loop back
  for (let i = 0; i < 5; i++) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { 
         "Content-Type": "application/json", 
         "anthropic-dangerous-direct-browser-access": "true",
         "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
         "anthropic-version": "2023-06-01"
                },
      body: JSON.stringify({
        model: "claude-sonnet-4-5",
        max_tokens: 1000,
        system: systemPrompt,
        tools: TOOLS,
        messages: currentMessages,
      })
    });

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);

    // If Claude is done (no tool calls), return the text response
    if (data.stop_reason === "end_turn") {
      const text = data.content.filter(b => b.type === "text").map(b => b.text).join("");
      return { text, toolCalls: [] };
    }

    // If Claude wants to use tools, execute them and loop back
    if (data.stop_reason === "tool_use") {
      const toolUseBlocks = data.content.filter(b => b.type === "tool_use");
      const toolResults = toolUseBlocks.map(block => ({
        type: "tool_result",
        tool_use_id: block.id,
        content: executeTool(block.name, block.input)
      }));

      // Add Claude's response + tool results to message history
      currentMessages = [
        ...currentMessages,
        { role: "assistant", content: data.content },
        { role: "user", content: toolResults }
      ];

      // Store tool calls for display
      if (i === 0) {
        const calls = toolUseBlocks.map(b => ({ name: b.name, input: b.input }));
        // Continue loop — Claude will now synthesize the tool results
        continue;
      }
    }
  }
  return { text: "Agent loop limit reached. Please try again.", toolCalls: [] };
}

// ─────────────────────────────────────────────────────────────────────────────
// UI
// ─────────────────────────────────────────────────────────────────────────────

const RISK_COLOR = { LOW:"#10b981", MEDIUM:"#f59e0b", HIGH:"#f97316", CRITICAL:"#ef4444" };

const SUGGESTIONS = {
  AR: [
    "Pull up Coastal Collision — are orders safe to release?",
    "Which accounts are critical risk right now?",
    "Show me all accounts with orders on hold",
    "Metro Auto Parts credit status",
    "Which customers have >10% AR over 90 days?",
  ],
  Sales: [
    "Can I ship to Metro Auto Parts today?",
    "Greenfield Salvage — any issues?",
    "Show me my high-risk accounts",
    "Coastal Collision order status",
  ],
  Manager: [
    "Portfolio summary — how many critical accounts?",
    "Which collision accounts need attention?",
    "Coastal Collision — full risk picture",
    "Compare Metro Auto Parts vs FastTrack Heavy Truck",
  ]
};

function ToolBadge({ call }) {
  return (
    <div style={{ display:"inline-flex", alignItems:"center", gap:6, background:"#0c1a2e", border:"1px solid #1e3a5f", borderRadius:6, padding:"4px 10px", fontSize:10, color:"#60a5fa", fontFamily:"'DM Mono',monospace", margin:"4px 0" }}>
      <span style={{ opacity:0.6 }}>⚙</span>
      <span>{call.name}</span>
      {call.input.customer_id && <span style={{ color:"#4b5563" }}>→ {call.input.customer_id}</span>}
      {call.input.risk_level && <span style={{ color:"#4b5563" }}>→ risk:{call.input.risk_level}</span>}
      {call.input.on_hold && <span style={{ color:"#4b5563" }}>→ on_hold:true</span>}
    </div>
  );
}

function Message({ msg }) {
  if (msg.role === "user") {
    return (
      <div style={{ display:"flex", justifyContent:"flex-end", animation:"fadeUp 0.25s ease" }}>
        <div style={{ background:"#1d4ed8", borderRadius:"14px 14px 2px 14px", padding:"10px 16px", maxWidth:"72%", fontSize:13, color:"#fff", lineHeight:1.6 }}>{msg.content}</div>
      </div>
    );
  }

  return (
    <div style={{ display:"flex", gap:10, animation:"fadeUp 0.25s ease" }}>
      <div style={{ width:30, height:30, borderRadius:8, background:"linear-gradient(135deg,#1d4ed8,#0891b2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, flexShrink:0, marginTop:2 }}>◈</div>
      <div style={{ flex:1, maxWidth:"85%" }}>
        {msg.toolCalls?.length > 0 && (
          <div style={{ marginBottom:8 }}>
            {msg.toolCalls.map((c, i) => <ToolBadge key={i} call={c} />)}
          </div>
        )}
        <div style={{ background:"#0c1220", border:"1px solid #1a2540", borderRadius:"2px 14px 14px 14px", padding:"12px 16px", fontSize:13, color:"#e2e8f0", lineHeight:1.7, whiteSpace:"pre-wrap" }}>
          {msg.content}
        </div>
      </div>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div style={{ display:"flex", gap:10, alignItems:"flex-start" }}>
      <div style={{ width:30, height:30, borderRadius:8, background:"linear-gradient(135deg,#1d4ed8,#0891b2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, flexShrink:0 }}>◈</div>
      <div style={{ background:"#0c1220", border:"1px solid #1a2540", borderRadius:"2px 14px 14px 14px", padding:"12px 16px", display:"flex", gap:5, alignItems:"center" }}>
        {[0,1,2].map(i => (
          <div key={i} style={{ width:7, height:7, borderRadius:"50%", background:"#334155", animation:`bounce 1.2s ${i*0.2}s infinite ease-in-out` }} />
        ))}
      </div>
    </div>
  );
}

export default function AgentChat() {
  const [role, setRole] = useState("AR");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiHistory, setApiHistory] = useState([]); // raw Claude API message history
  const bottomRef = useRef();
  const inputRef = useRef();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior:"smooth" });
  }, [messages, loading]);

  // Reset conversation when role switches
  const switchRole = (newRole) => {
    setRole(newRole);
    setMessages([]);
    setApiHistory([]);
  };

  const sendMessage = async (text) => {
    const query = text || input.trim();
    if (!query || loading) return;
    setInput("");

    const userMsg = { role:"user", content:query };
    setMessages(m => [...m, { role:"user", content:query }]);
    setLoading(true);

    const newHistory = [...apiHistory, userMsg];

    try {
      // Parse tool calls from Claude's intermediate responses
      // We do a custom call here so we can intercept tool_use blocks
      const systemPrompt = buildSystemPrompt(role);
      let currentMessages = [...newHistory];
      let finalText = "";
      let allToolCalls = [];

      for (let i = 0; i < 5; i++) {
        const response = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
                headers: { 
         "Content-Type": "application/json", 
         "anthropic-dangerous-direct-browser-access": "true",
         "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
         "anthropic-version": "2023-06-01"
                },
          body: JSON.stringify({
            model: "claude-sonnet-4-5",
            max_tokens: 1000,
            system: systemPrompt,
            tools: TOOLS,
            messages: currentMessages,
          })
        });

        const data = await response.json();
        if (data.error) throw new Error(data.error.message);

        if (data.stop_reason === "end_turn") {
          finalText = data.content.filter(b => b.type === "text").map(b => b.text).join("");
          // Update API history with assistant response
          setApiHistory([...currentMessages, { role:"assistant", content: data.content }]);
          break;
        }

        if (data.stop_reason === "tool_use") {
          const toolUseBlocks = data.content.filter(b => b.type === "tool_use");
          allToolCalls.push(...toolUseBlocks.map(b => ({ name:b.name, input:b.input })));

          const toolResults = toolUseBlocks.map(block => ({
            type: "tool_result",
            tool_use_id: block.id,
            content: executeTool(block.name, block.input)
          }));

          currentMessages = [
            ...currentMessages,
            { role:"assistant", content:data.content },
            { role:"user", content:toolResults }
          ];
        }
      }

      setMessages(m => [...m, { role:"assistant", content:finalText, toolCalls:allToolCalls }]);
    } catch (err) {
      setMessages(m => [...m, { role:"assistant", content:`Error: ${err.message}\n\nCheck that your Anthropic API key is configured.`, toolCalls:[] }]);
    }

    setLoading(false);
    inputRef.current?.focus();
  };

  const suggestions = SUGGESTIONS[role] || SUGGESTIONS.AR;

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=DM+Mono:wght@400;500&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        body{background:#030912;}
        @keyframes fadeUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes bounce{0%,80%,100%{transform:scale(0.6);opacity:0.4}40%{transform:scale(1);opacity:1}}
        textarea:focus,input:focus{outline:none;}
        ::-webkit-scrollbar{width:3px;} ::-webkit-scrollbar-thumb{background:#1e293b;border-radius:2px;}
      `}</style>

      <div style={{ height:"100vh", display:"flex", flexDirection:"column", background:"#030912", fontFamily:"'DM Mono',monospace", color:"#f1f5f9" }}>

        {/* Header */}
        <div style={{ padding:"0 24px", height:54, display:"flex", alignItems:"center", borderBottom:"1px solid #0f172a", background:"#060d1a", flexShrink:0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={{ width:32, height:32, borderRadius:8, background:"linear-gradient(135deg,#1d4ed8,#0891b2)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:15 }}>◈</div>
            <div>
              <div style={{ fontSize:13, fontWeight:700, color:"#f1f5f9", fontFamily:"'Syne',sans-serif" }}>Customer Risk Agent</div>
              <div style={{ fontSize:9, color:"#334155" }}>Dremio · Semarchy MDM · consumption.customer_360</div>
            </div>
          </div>

          {/* Role switcher */}
          <div style={{ marginLeft:"auto", display:"flex", gap:4, background:"#0c1220", borderRadius:8, padding:3, border:"1px solid #1a2540" }}>
            {["AR","Sales","Manager"].map(r => (
              <button key={r} onClick={() => switchRole(r)} style={{ padding:"5px 14px", borderRadius:6, background:role===r ? "#1d4ed8" : "transparent", color:role===r ? "#fff" : "#4b5563", border:"none", cursor:"pointer", fontSize:11, fontFamily:"'DM Mono',monospace", transition:"all 0.15s" }}>
                {r}
              </button>
            ))}
          </div>

          <div style={{ marginLeft:16, display:"flex", alignItems:"center", gap:6 }}>
            <div style={{ width:6, height:6, borderRadius:"50%", background:"#10b981" }} />
            <span style={{ fontSize:9, color:"#334155" }}>Live</span>
          </div>
        </div>

        {/* Role context banner */}
        <div style={{ padding:"8px 24px", background:"#070e1c", borderBottom:"1px solid #0f172a", display:"flex", alignItems:"center", gap:8 }}>
          <span style={{ fontSize:10, color:"#334155" }}>Viewing as:</span>
          <span style={{ fontSize:10, color:"#60a5fa", fontWeight:600 }}>{role} Analyst</span>
          <span style={{ fontSize:10, color:"#1e3a5f" }}>·</span>
          <span style={{ fontSize:10, color:"#334155" }}>
            {role === "AR" && "Full AR detail, disputes, aging, escalation flags"}
            {role === "Sales" && "Order release status and credit headroom — risk level only"}
            {role === "Manager" && "Full detail + portfolio summaries"}
          </span>
        </div>

        {/* Messages */}
        <div style={{ flex:1, overflow:"auto", padding:"24px 24px 0" }}>
          {messages.length === 0 && (
            <div style={{ textAlign:"center", paddingTop:40, animation:"fadeUp 0.4s ease" }}>
              <div style={{ fontSize:32, marginBottom:12 }}>◈</div>
              <div style={{ fontSize:16, fontWeight:700, color:"#f1f5f9", fontFamily:"'Syne',sans-serif", marginBottom:8 }}>Customer 360 Risk Agent</div>
              <div style={{ fontSize:12, color:"#334155", maxWidth:360, margin:"0 auto", lineHeight:1.7 }}>
                Ask about any customer — credit exposure, AR aging, open orders, risk flags. Data from Semarchy MDM via Dremio.
              </div>
              <div style={{ marginTop:32, display:"flex", flexWrap:"wrap", gap:8, justifyContent:"center", maxWidth:560, margin:"32px auto 0" }}>
                {suggestions.map(s => (
                  <button key={s} onClick={() => sendMessage(s)} style={{ fontSize:11, padding:"8px 14px", borderRadius:20, background:"#0c1220", color:"#4b5563", border:"1px solid #1a2540", cursor:"pointer", fontFamily:"'DM Mono',monospace", transition:"all 0.15s", textAlign:"left" }}
                    onMouseEnter={e => { e.target.style.borderColor="#1d4ed8"; e.target.style.color="#60a5fa"; }}
                    onMouseLeave={e => { e.target.style.borderColor="#1a2540"; e.target.style.color="#4b5563"; }}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display:"flex", flexDirection:"column", gap:16, paddingBottom:24 }}>
            {messages.map((m, i) => <Message key={i} msg={m} />)}
            {loading && <TypingIndicator />}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Quick suggestions (post-conversation) */}
        {messages.length > 0 && !loading && (
          <div style={{ padding:"8px 24px 0", display:"flex", gap:6, flexWrap:"wrap" }}>
            {suggestions.slice(0,3).map(s => (
              <button key={s} onClick={() => sendMessage(s)} style={{ fontSize:10, padding:"5px 12px", borderRadius:16, background:"#0c1220", color:"#334155", border:"1px solid #1a2540", cursor:"pointer", fontFamily:"'DM Mono',monospace" }}>{s}</button>
            ))}
          </div>
        )}

        {/* Input */}
        <div style={{ padding:"12px 24px 20px", borderTop:"1px solid #0f172a", marginTop:8 }}>
          <div style={{ display:"flex", gap:10, background:"#0c1220", border:"1px solid #1a2540", borderRadius:12, padding:"10px 14px", alignItems:"flex-end" }}>
            <textarea ref={inputRef} value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }}}
              placeholder="Ask about a customer, risk level, or portfolio…"
              rows={1} style={{ flex:1, background:"transparent", border:"none", color:"#e2e8f0", fontSize:13, fontFamily:"'DM Mono',monospace", resize:"none", lineHeight:1.5, maxHeight:80 }} />
            <button onClick={() => sendMessage()} disabled={loading || !input.trim()}
              style={{ background: loading || !input.trim() ? "#0f1f3a" : "linear-gradient(135deg,#1d4ed8,#0891b2)", border:"none", borderRadius:8, color: loading || !input.trim() ? "#334155" : "#fff", padding:"7px 16px", fontSize:12, cursor: loading || !input.trim() ? "default" : "pointer", fontFamily:"'DM Mono',monospace", transition:"all 0.15s", whiteSpace:"nowrap" }}>
              {loading ? "…" : "Send ↵"}
            </button>
          </div>
          <div style={{ fontSize:9, color:"#1e3a5f", marginTop:6, textAlign:"center" }}>
            READ-ONLY · Cannot modify credit limits, release orders, or update records · Switch roles top-right to change data scope
          </div>
        </div>
      </div>
    </>
  );
}