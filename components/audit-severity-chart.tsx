"use client";
import { ResponsiveContainer, RadialBarChart, RadialBar, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
type FindingLike = { severity: string; title?: string; observation?: string; recommendation?: string };
const colors = ["#9f294b", "#d49a45", "#8c8790"];
const categories = [
 {name:"Product information",test:/product|specification|dimension|size|fit|ingredient|image/i},
 {name:"Trust & proof",test:/trust|review|proof|warranty|guarantee|claim|contact/i},
 {name:"Delivery & returns",test:/shipping|delivery|return|refund|exchange/i},
 {name:"Offer & value",test:/offer|price|value|benefit|discount/i},
 {name:"Purchase action",test:/button|checkout|purchase|cart|call to action|link/i},
 {name:"Technical & discovery",test:/title|meta|canonical|heading|structured data|viewport|seo/i}
];
export default function AuditSeverityChart({findings}:{findings:FindingLike[]}) {
 const high=findings.filter(f=>f.severity==="HIGH").length, medium=findings.filter(f=>f.severity==="MEDIUM").length, low=findings.filter(f=>f.severity==="LOW").length;
 const score=Math.max(0,Math.min(100,100-high*20-medium*10-low*4));
 const donut=[{name:"High",value:high},{name:"Medium",value:medium},{name:"Low",value:low}].filter(x=>x.value>0);
 const bars=categories.map(c=>{const issues=findings.filter(f=>c.test.test([f.title,f.observation,f.recommendation].join(" "))).length;return{name:c.name,score:Math.max(0,100-issues*12),issues};});
 return <section className="card audit-summary-charts"><div className="label">AUDIT SUMMARY</div><h2>What needs attention</h2><div className="audit-summary-grid">
  <article className="audit-chart-panel"><h3>Overall score</h3><div className="audit-gauge"><ResponsiveContainer width="100%" height={190}><RadialBarChart innerRadius="72%" outerRadius="100%" data={[{name:"Score",value:score,fill:"#8f2343"}]} startAngle={180} endAngle={0}><RadialBar dataKey="value" cornerRadius={12} background={{fill:"#f0e6e9"}}/></RadialBarChart></ResponsiveContainer><strong>{score}<small>/100</small></strong></div><p>{findings.length} recorded issue(s)</p></article>
  <article className="audit-chart-panel"><h3>Issues by severity</h3>{donut.length?<><div className="audit-donut"><ResponsiveContainer width="100%" height={190}><PieChart><Pie data={donut} dataKey="value" nameKey="name" innerRadius={55} outerRadius={82} paddingAngle={3}>{donut.map((item,i)=><Cell key={item.name} fill={colors[i]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer></div><div className="audit-chart-legend">{[{name:"High",value:high},{name:"Medium",value:medium},{name:"Low",value:low}].map((x,i)=><span key={x.name}><i style={{background:colors[i]}}/>{x.name}: {x.value}</span>)}</div></>:<p>No findings recorded.</p>}</article>
  <article className="audit-chart-panel audit-category-panel"><h3>Category scores</h3><ResponsiveContainer width="100%" height={250}><BarChart data={bars} layout="vertical" margin={{left:8,right:18,top:4,bottom:4}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" domain={[0,100]} tick={{fontSize:10}}/><YAxis type="category" dataKey="name" width={112} tick={{fontSize:10}}/><Tooltip formatter={(value: number | string | Array<number | string>)=>[String(value)+"/100","Score"]}/><Bar dataKey="score" fill="#8f2343" radius={[0,6,6,0]}/></BarChart></ResponsiveContainer></article>
 </div><p className="muted audit-score-note">Scores use saved findings only: High −20, Medium −10, Low −4. Category scores use 12 points per matching issue. These are prioritisation indicators, not revenue forecasts.</p></section>;
}