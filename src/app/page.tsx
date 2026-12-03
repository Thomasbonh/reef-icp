import { EvidenceMatrix } from './evidence-matrix';
import { ReportReader } from './report-reader';

export default function Home() {
  return (
    <>
      <header className="masthead">
        <h1>Evidence-first ICP report reader</h1>
        <p>
          Reads a supported laboratory report without pretending that different laboratories are
          interchangeable.
        </p>
      </header>
      <main>
        <section className="limits" aria-label="What this reads, and what it does not">
          <h2>Before you upload</h2>
          <ul>
            <li>
              <strong>ATI only, and only its German PDF reports.</strong> No other laboratory is
              read yet. Triton, ICP Analysis and Reef Labs publish results as web pages rather than
              PDFs; Oceamo and Fauna Marin have no parser here.
            </li>
            <li>
              <strong>No account, no storage, no history.</strong> The file is sent to this server,
              read in memory for one request and discarded. The application does not write it to
              disk or log its contents. Come back tomorrow and this page will not know you.
            </li>
            <li>
              <strong>This is not dosing advice.</strong> It shows the distance between your
              measurement and natural seawater. What to do about that is not its business.
            </li>
          </ul>
        </section>
        <ReportReader />
        <EvidenceMatrix />
        <p className="colophon">
          Natural seawater values are the Reference Composition of Standard Seawater at 35 PSU
          (Millero et al. 2008, as tabulated in the TEOS-10 Manual), converted per litre with a
          density computed from the TEOS-10 equation of state at 25 °C. Only the major elements have
          a sourced seawater value; trace elements are shown but not placed on the scale.
        </p>
      </main>
    </>
  );
}
