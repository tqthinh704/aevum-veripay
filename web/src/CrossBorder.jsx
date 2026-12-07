import React, { useMemo, useState } from "react";

const milestones = ["FIRST_MILE", "CN_DOMESTIC", "AT_CN_BORDER", "CN_CUSTOMS_CLEARED", "VN_CUSTOMS_CLEARED", "VN_WAREHOUSE", "LAST_MILE_DELIVERED"];
const scenarios = [
  { key: "happy", title: "Happy path", status: "Delivered", stage: 4, milestone: 7, amount: 12800, vn: 12800, sg: 0, vendor: 12800, refund: 0, note: "Seven declared milestones complete. Refunds close once VN customs clears." },
  { key: "stage1", title: "Stage 1 · before factory dispatch", status: "Refunded", stage: 1, milestone: 0, amount: 8600, vn: 8600, sg: 0, vendor: 0, refund: 8600, note: "Factory cannot meet the order. Freeze before FIRST_MILE; full principal back, zero fees." },
  { key: "stage2", title: "Stage 2 · CN border incident", status: "Refund review", stage: 2, milestone: 3, amount: 15400, vn: 15400, sg: 0, vendor: 15400, refund: 15400, fee: 220, feeBearer: "VENDOR", note: "Goods principal is returned. The declared contract assigns first-mile cost to the vendor." },
  { key: "stage3", title: "Stage 3 · held at VN border", status: "2 approvals", stage: 3, milestone: 4, amount: 19600, vn: 19600, sg: 0, vendor: 19600, refund: 20000, customs: 400, note: "Goods plus evidenced customs costs split among four registered recipients; SG Treasury and OPS approve." }
];
const payees = {
  "@orchid-buyers": { name: "Orchid Buying Desk", account: "0x21…A91C" },
  "@river-vendor": { name: "River Trading House", account: "0x84…7D20" },
  "@loom-workshop": { name: "Loom Workshop", account: "0x11…05E2" },
  "@border-cargo": { name: "Border Cargo Desk", account: "0x52…C6A4" },
  "@customs-docs": { name: "Customs Document Desk", account: "0x6A…E1B8" }
};
const stageName = ["", "Before first mile", "Before CN customs", "CN cleared · VN border hold", "VN customs cleared · closed"];
function linesFor(s) {
  if (s.stage === 1) return [{handle:"@orchid-buyers",amount:String(s.amount),kind:"GOODS",destination:payees["@orchid-buyers"].account,evidence:true}];
  if (s.stage === 2) return [{handle:"@orchid-buyers",amount:String(s.amount),kind:"GOODS",destination:payees["@orchid-buyers"].account,evidence:true},{handle:"@border-cargo",amount:String(s.fee),kind:"FIRSTMILE_FEE",destination:payees["@border-cargo"].account,evidence:true}];
  if (s.stage === 4) return [{handle:"@orchid-buyers",amount:"0",kind:"GOODS",destination:payees["@orchid-buyers"].account,evidence:true}];
  return [
    {handle:"@orchid-buyers",amount:String(s.amount),kind:"GOODS",destination:payees["@orchid-buyers"].account,evidence:true},
    {handle:"@loom-workshop",amount:"180",kind:"CUSTOMS_COST",destination:payees["@loom-workshop"].account,evidence:true},
    {handle:"@border-cargo",amount:"120",kind:"CUSTOMS_COST",destination:payees["@border-cargo"].account,evidence:true},
    {handle:"@customs-docs",amount:"100",kind:"CUSTOMS_COST",destination:payees["@customs-docs"].account,evidence:true}
  ];
}

export default function CrossBorder() {
  const [active, setActive] = useState(scenarios[3]);
  const [lines, setLines] = useState(()=>linesFor(scenarios[3]));
  const [message, setMessage] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const goods = useMemo(() => lines.filter(x => x.kind === "GOODS").reduce((a,x)=>a+Number(x.amount||0),0), [lines]);
  const customs = useMemo(() => lines.filter(x => x.kind === "CUSTOMS_COST").reduce((a,x)=>a+Number(x.amount||0),0), [lines]);
  function validate() {
    const bad = lines.find(x => !payees[x.handle] || payees[x.handle].account !== x.destination);
    if (bad) return setMessage(`BLOCKED · CoP mismatch for ${bad.handle}. Registered account: ${payees[bad.handle]?.account || "no registered payee"}. No payout can proceed.`);
    if (active.stage === 4) return setMessage("BLOCKED · RefundWindowClosed after VN customs clearance.");
    if (active.stage === 3 && (!lines.filter(x=>x.kind === "CUSTOMS_COST").every(x=>x.evidence) || customs > (active.customs || 0))) return setMessage("BLOCKED · Customs line lacks evidence or exceeds documented costs.");
    const firstMile = lines.filter(x => x.kind === "FIRSTMILE_FEE").reduce((a,x)=>a+Number(x.amount||0),0);
    const goodsRequired = active.stage === 2 && active.feeBearer === "CUSTOMER" ? active.amount - Number(active.fee || 0) : active.amount;
    if (active.stage === 2 && firstMile !== Number(active.fee || 0)) return setMessage(`BLOCKED · First-mile fee lines must total ${Number(active.fee||0).toLocaleString()} USD.`);
    if (goods !== goodsRequired) return setMessage(`BLOCKED · Goods refund must equal ${goodsRequired.toLocaleString()} USD; current ${goods.toLocaleString()} USD.`);
    if (active.stage === 3) return setMessage("READY FOR TWO APPROVALS · CoP handle, registered account and amount match on every line. Required: SG Treasury + OPS.");
    return setMessage("READY FOR ONE AUTHORIZED APPROVAL · CoP recipient checks passed for every line.");
  }
  return <main className="xb-page">
    <header className="xb-head"><div><span className="xb-kicker">AEVUM · CROSS-BORDER SETTLEMENT</span><h1>VN → SG → CN</h1><p>Confirmation of Payee from VN receipt through split refunds.</p></div><span className="xb-testnet">TESTNET MODEL · tUSD8 · CHAIN 44005</span></header>
    <section className="xb-scenarios" aria-label="Order scenarios">{scenarios.map(s=><button key={s.key} className={`xb-scenario ${s.key===active.key?"selected":""}`} onClick={()=>{setActive(s);setLines(linesFor(s));setMismatch(false);setMessage("");}}><span>{s.title}</span><b>{s.status}</b><small>Order ${s.amount.toLocaleString()} · Stage {s.stage}</small></button>)}</section>
    <section className="xb-grid">
      <article className="card xb-main"><div className="xb-section-head"><div><span className="xb-kicker">ORDER · XB-{String(scenarios.indexOf(active)+1).padStart(3,"0")}</span><h2>{active.title}</h2></div><span className={`xb-stage stage-${active.stage}`}>Stage {active.stage} · {stageName[active.stage]}</span></div>
        <p className="xb-note">{active.note}</p>
        <div className="xb-timeline">{milestones.map((m,i)=><div className={`xb-milestone ${i<active.milestone?"done":""} ${i===active.milestone-1?"current":""}`} key={m}><span className="xb-dot">{i<active.milestone?"✓":String(i+1).padStart(2,"0")}</span><b>{m.replaceAll("_"," ")}</b><small>{i<active.milestone?"Attested · evidence hash recorded":i===active.milestone?"Current checkpoint":"Awaiting logistics attestation"}</small></div>)}</div>
        <div className="xb-ledger"><h3>Who holds or advances the funds</h3><div className="xb-ledger-row"><span><b>Vietnam entity</b><small>Customer receipt reported off-chain</small></span><strong>${active.vn.toLocaleString()}</strong></div><div className="xb-ledger-row"><span><b>Singapore treasury · pre-fund</b><small>Ear-marked before VN remittance settles</small></span><strong>${active.sg.toLocaleString()}</strong></div><div className="xb-ledger-row"><span><b>CN vendor / factory</b><small>Vendor payment and factory payment reported</small></span><strong>${active.vendor.toLocaleString()}</strong></div><div className="xb-ledger-row refund"><span><b>Refund allocation</b><small>{active.feeBearer?`First-mile fee bearer: ${active.feeBearer}`:active.customs?"Includes evidenced customs costs":"Four-stage refund policy applies"}</small></span><strong>${active.refund.toLocaleString()}</strong></div></div>
      </article>
      <article className="card xb-refund"><div className="xb-section-head"><div><span className="xb-kicker">PAYEE CONTROL</span><h2>Refund proposal</h2></div><span className="pill">CoP enforced</span></div><p>Each line binds a registered payee handle to its verified account and exact amount before approval.</p><div className="xb-lines">{lines.map((line,i)=><div className="xb-line" key={i}><label>Recipient handle<select value={line.handle} onChange={e=>setLines(ls=>ls.map((x,j)=>j===i?{...x,handle:e.target.value,destination:payees[e.target.value]?.account||""}:x))}>{Object.keys(payees).map(h=><option key={h}>{h}</option>)}</select></label><label>Amount (USD)<input type="number" min="0" value={line.amount} onChange={e=>setLines(ls=>ls.map((x,j)=>j===i?{...x,amount:e.target.value}:x))}/></label><label>Line kind<select value={line.kind} onChange={e=>setLines(ls=>ls.map((x,j)=>j===i?{...x,kind:e.target.value}:x))}><option>GOODS</option><option>CUSTOMS_COST</option><option>FIRSTMILE_FEE</option></select></label><div className="xb-bound"><span>Registered account</span><code>{line.destination}</code><b>✓ {payees[line.handle]?.name}</b></div><button className="xb-remove" onClick={()=>setLines(ls=>ls.filter((_,j)=>i!==j))} aria-label={`Remove ${line.handle}`}>×</button></div>)}</div><button className="xb-add" onClick={()=>setLines(ls=>[...ls,{handle:"@border-cargo",amount:"0",kind:"CUSTOMS_COST",destination:payees["@border-cargo"].account,evidence:false}])}>＋ Add recipient</button><button className="xb-mismatch" onClick={()=>{setMismatch(v=>!v);setLines(ls=>ls.map((x,j)=>j===0?{...x,destination:mismatch?payees[x.handle].account:"0xDEAD…0000"}:x));setMessage("");}}>{mismatch?"Restore registered account":"Simulate outdated account details"}</button><div className="xb-totals"><span>Goods required<strong>${goods.toLocaleString()}</strong></span><span>Customs evidence<strong>${customs.toLocaleString()} / ${Number(active.customs||0).toLocaleString()}</strong></span></div><button className="primary xb-validate" onClick={validate}>Validate CoP & approval rule</button>{message&&<div className={`banner ${message.startsWith("BLOCKED")?"bad":"good"}`} role="status">{message}</div>}<div className="xb-approval"><b>Refund policy</b><span>1 · Before FIRST_MILE: full principal · 0 fee</span><span>2 · Before CN customs: goods + agreed first-mile fee bearer</span><span>3 · CN cleared, VN held: goods + evidenced customs · SG + OPS</span><span>4 · After VN customs: closed · RefundWindowClosed</span></div></article>
    </section><footer className="xb-foot">Illustrative testnet workflow only. VN receipt, commercial terms and logistics evidence remain off-chain attestations; this is not a legal, FX or banking compliance claim.</footer>
  </main>;
}
