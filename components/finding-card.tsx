type Evidence = { id?: string; type: string; source: string; location?: string | null; content: string };
type Finding = { id: string; title: string; severity: string; confidence: string; observation: string; whyItMatters: string; recommendation: string; evidence: Array<{ evidence: Evidence }> };
function expectedFor(f: Finding) {
  const title = f.title.toLowerCase();
  if (title.includes("title")) return "A clear, page-specific title is present.";
  if (title.includes("meta description")) return "A concise page description is present.";
  if (title.includes("canonical")) return "The preferred page URL is declared when needed.";
  if (title.includes("viewport")) return "A mobile viewport is declared.";
  if (title.includes("h1")) return "A clear primary heading is present.";
  if (title.includes("image") && title.includes("alt")) return "Informative images have useful alternative text.";
  if (title.includes("commercial action")) return "The next customer action is clear and accessible.";
  if (title.includes("structured data")) return "Structured data accurately describes the page.";
  return "The page contains the required signal for this check.";
}
export default function FindingCard({ finding }: { finding: Finding; baseUrl?: string }) {
  const priority = finding.severity === "HIGH" ? "High priority" : finding.severity === "MEDIUM" ? "Medium priority" : "Low priority";
  const lowConfidence = /LOW|MEDIUM/i.test(finding.confidence);
  return <article className="finding finding-detail-card">
    <div className="finding-priority-row"><span className={"finding-priority finding-priority-" + finding.severity.toLowerCase()}>{priority}</span>{lowConfidence && <span className="finding-confidence">Low confidence · verify manually</span>}</div>
    <h3>{finding.title}</h3>
    <div className="expected-found-grid"><div><span>Expected</span><p>{expectedFor(finding)}</p></div><div><span>Found</span><p>{finding.observation}</p></div></div>
    <p className="finding-why"><strong>Why it matters:</strong> {finding.whyItMatters}</p>
    <div className="finding-suggested-fix"><span>Suggested fix</span><p><strong>How to fix:</strong> {finding.recommendation}</p></div>
    {finding.evidence.length > 0 && <details className="finding-technical"><summary>Technical details · {finding.evidence.length} evidence item(s)</summary>
      {finding.evidence.map((row, index) => <div key={(row.evidence.id || row.evidence.source) + index} className="finding-technical-item"><span>{row.evidence.type.replaceAll("_", " ")} · {row.evidence.location || row.evidence.source}</span><pre>{row.evidence.content}</pre></div>)}
    </details>}
  </article>;
}