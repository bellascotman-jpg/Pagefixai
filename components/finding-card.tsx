type Evidence = { id?: string; type: string; source: string; location?: string | null; content: string };
type Finding = { id: string; title: string; severity: string; confidence: string; observation: string; whyItMatters: string; recommendation: string; evidence: Array<{ evidence: Evidence }> };
function expectedFor(f: Finding) {
  const expected: Record<string, string> = {
    "Product page content could not be verified by the audit crawler": "The page should return complete, readable product-page HTML to the inspection.",
    "Page returned an HTTP error status": "The page should return a successful response for its intended public URL.",
    "Missing page title": "A concise, page-specific document title should describe this page.",
    "Page title is long": "The most useful page description should appear near the start of the title.",
    "Missing meta description": "A concise description matching the visible page content should be present.",
    "Meta description is long": "The opening of the description should communicate the page accurately.",
    "Canonical link not detected": "A preferred URL should be declared when canonical handling is needed.",
    "Mobile viewport metadata not detected": "The document should declare a viewport that matches the device width.",
    "Robots metadata includes noindex": "Indexing directives should match the page's intended visibility.",
    "Social sharing metadata is incomplete": "Open Graph title and description should describe the shared page accurately.",
    "No H1 heading detected in retrieved HTML": "A clear primary heading should identify the page's main topic or offer.",
    "Multiple visible H1 headings": "The heading outline should make the page's primary proposition clear.",
    "No clearly labeled commercial action detected": "The primary purchase, booking or lead action should be clear and usable.",
    "Image elements missing alternative text": "Informative images should have useful alternative text; decorative images should use empty alt text.",
    "Link elements without an accessible text label": "Meaningful links should expose an accessible name that explains their purpose.",
    "Structured data contains invalid JSON": "Each JSON-LD script should parse as valid JSON before schema validation.",
    "Product structured data not detected": "Product pages should expose accurate Product structured data when appropriate.",
    "No visible images detected": "The page should show relevant product or contextual imagery when visuals are needed to explain the offer."
  };
  return expected[f.title] ?? "The page should meet the requirement described by this finding.";
}
export default function FindingCard({ finding }: { finding: Finding; baseUrl?: string }) {
  const priority = finding.severity === "HIGH" ? "High priority" : finding.severity === "MEDIUM" ? "Medium priority" : "Low priority";
  const lowConfidence = /LOW/i.test(finding.confidence);
  return <article className="finding finding-detail-card">
    <div className="finding-priority-row"><span className={"finding-priority finding-priority-" + finding.severity.toLowerCase()}>{priority}</span>{lowConfidence && <span className="finding-confidence">Low confidence · verify manually</span>}</div>
    <h3>{finding.title}</h3>
    <div className="expected-found-grid"><div><span>Expected</span><p>{expectedFor(finding)}</p></div><div><span>Found</span><p>{finding.observation}</p></div></div>
    <div className="finding-suggested-fix"><span>Suggested fix</span><p className="finding-why"><strong>Why it matters:</strong> {finding.whyItMatters}</p><p className="finding-fix"><strong>How to fix:</strong> {finding.recommendation}</p></div>
    {finding.evidence.length > 0 && <details className="finding-technical"><summary>Technical details · {finding.evidence.length} evidence item(s)</summary>
      {finding.evidence.map((row, index) => <div key={(row.evidence.id || row.evidence.source) + index} className="finding-technical-item"><span>{row.evidence.type.replaceAll("_", " ")} · {row.evidence.location || row.evidence.source}</span><pre>{row.evidence.content}</pre></div>)}
    </details>}
  </article>;
}