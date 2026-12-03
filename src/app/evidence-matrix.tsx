import { LAB_EVIDENCE } from '@/lib/lab-evidence';

export function EvidenceMatrix() {
  return (
    <section className="evidence-register" aria-labelledby="evidence-register-title">
      <div className="section-heading">
        <p>Evidence register</p>
        <h2 id="evidence-register-title">What is documented, and what this reader actually uses</h2>
        <p>
          Experienced reefkeepers may already know much of this informally. This register makes the
          sources, gaps and non-comparability explicit. “Not loaded” describes this project; it does
          not claim that a laboratory has never published the information.
        </p>
      </div>

      <div className="evidence-table-wrap">
        <table className="evidence-table">
          <thead>
            <tr>
              <th scope="col">Laboratory</th>
              <th scope="col">Report input</th>
              <th scope="col">Reference evidence</th>
              <th scope="col">Precision evidence</th>
              <th scope="col">Use in this reader</th>
            </tr>
          </thead>
          <tbody>
            {LAB_EVIDENCE.map((entry) => (
              <tr key={entry.lab}>
                <th scope="row" data-label="Laboratory">
                  {entry.name}
                  <span className="source-list">
                    {entry.sources.map((source, index) => (
                      <span key={source.url}>
                        {index > 0 && ' · '}
                        <a href={source.url}>{source.label}</a>{' '}
                        <span className="retrieved">read {source.retrieved}</span>
                      </span>
                    ))}
                  </span>
                </th>
                <td data-label="Report input">{entry.reportInput}</td>
                <td data-label="Reference evidence">{entry.referenceEvidence}</td>
                <td data-label="Precision evidence">{entry.precisionEvidence}</td>
                <td data-label="Use in this reader">{entry.readerUse}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="evidence-rules" aria-label="Rules for using the evidence">
        <li>Same laboratory and method only.</li>
        <li>Exact published concentration only; no interpolation or extrapolation.</li>
        <li>An unavailable figure remains unavailable; no borrowed threshold fills the gap.</li>
        <li>No dosing recommendation is produced.</li>
      </ul>
    </section>
  );
}
