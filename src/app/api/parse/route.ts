/**
 * Reads an uploaded ICP report and returns the normalised analysis.
 *
 * The bytes are sent to this server, live in memory for the length of this request, and
 * are never written to disk or logged by the application.
 */

import { analyse, type Analysis } from '@/lib/analysis';
import { identifyUnsupportedLab, parseReport } from '@/lib/parsers/registry';
import { readPdf } from '@/lib/sources/pdf';
import { describeSourceFailure } from '@/lib/sources/types';
import type { LabId } from '@/lib/types';

export const runtime = 'nodejs';

/**
 * A report is read and thrown away inside one invocation. Anything that takes longer than
 * this is not a report this tool can read, and the function is killed rather than left to
 * grind.
 */
export const maxDuration = 15;

/**
 * A real ICP report is 20–500 kB. Four megabytes is generous.
 *
 * It is also deliberately **below the platform's own request-body limit** (Vercel rejects
 * a serverless function payload over about 4.5 MB). Above that the platform answers with
 * its own plain-text error page and this handler never runs — so the cap is set low enough
 * that the message the user sees is this one, written for them, rather than
 * FUNCTION_PAYLOAD_TOO_LARGE.
 */
export const MAX_BYTES = 4 * 1024 * 1024;

/** unpdf on a pathological file can spin; bound it independently of the platform timeout. */
const PARSE_TIMEOUT_MS = 10_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | 'timed-out'> {
  return Promise.race([work, new Promise<'timed-out'>((resolve) => setTimeout(() => resolve('timed-out'), ms))]);
}

export interface ParseSuccess {
  ok: true;
  lab: LabId;
  reports: Array<{
    submissionId: string | null;
    reportId: string | null;
    sampleDate: string | null;
    salinityPsu: number | null;
    waterType: string;
    analysis: Analysis;
  }>;
}

export interface ParseFailure {
  ok: false;
  /** Shown to the person, as written. */
  message: string;
  detail?: string;
  /**
   * Present only when the failure is "this laboratory is not read yet". The name when the
   * document identified itself, `null` when it did not. Absent for every other failure,
   * so the page knows when to invite a report and when not to.
   */
  unreadLab?: string | null;
}

export type ParseResponse = ParseSuccess | ParseFailure;

function fail(message: string, detail?: string, status = 400): Response {
  return Response.json({ ok: false, message, detail } satisfies ParseFailure, { status });
}

function unreadLab(message: string, lab: string | null): Response {
  return Response.json({ ok: false, message, unreadLab: lab } satisfies ParseFailure, { status: 400 });
}

export async function POST(request: Request): Promise<Response> {
  // Refuse on the declared size before reading a byte, so an oversized upload is never
  // buffered into the function's memory in the first place.
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    return fail(
      `That upload is ${(declared / 1024 / 1024).toFixed(1)} MB. An ICP report is well under ${MAX_BYTES / 1024 / 1024} MB.`,
      undefined,
      413
    );
  }

  let file: File | null = null;
  try {
    const form = await request.formData();
    const field = form.get('file');
    if (field instanceof File) file = field;
  } catch {
    return fail('That upload could not be read.');
  }

  if (!file) return fail('No file was attached.');
  if (file.size > MAX_BYTES) {
    return fail(
      `That file is ${(file.size / 1024 / 1024).toFixed(1)} MB. An ICP report is well under ${MAX_BYTES / 1024 / 1024} MB.`,
      undefined,
      413
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const source = await withTimeout(readPdf(bytes), PARSE_TIMEOUT_MS);
  if (source === 'timed-out') {
    return fail('That PDF took too long to read and was abandoned.', undefined, 504);
  }
  if (!source.ok) return fail(describeSourceFailure(source.reason), source.detail);

  const parsed = parseReport(source.document.text);
  if (!parsed.ok) {
    if (parsed.reason === 'no-lab-matched') {
      const guess = identifyUnsupportedLab(source.document.text);
      return unreadLab(
        guess
          ? `This looks like a report from ${guess}. ${guess} is not read yet — ATI is the only laboratory supported so far.`
          : 'This is a readable PDF, but not one this tool recognises. ATI is the only laboratory read so far.',
        guess
      );
    }
    if (parsed.reason === 'unusable-report') {
      return fail(
        `This ${parsed.lab.toUpperCase()} report was recognised, but too little of it could be read safely. No partial table was produced.`,
        parsed.detail
      );
    }
    return fail(
      'This report matched more than one laboratory, which should not happen.',
      `matched: ${parsed.candidates.join(', ')}`
    );
  }

  return Response.json({
    ok: true,
    lab: parsed.lab,
    reports: parsed.reports.map((report) => ({
      submissionId: report.submissionId,
      reportId: report.reportId,
      sampleDate: report.sampleDate,
      salinityPsu: report.salinityPsu,
      waterType: report.waterType,
      analysis: analyse(report),
    })),
  } satisfies ParseSuccess);
}
