// Visual snapshots sit behind this small interface (docs/ARCHITECTURE.md, section 12), so the
// runner does not care whether a picture only goes to disk or is also sent to Applitools.
import type { InPage, VisualRecord } from '../core/index.js';

/** The journey a picture belongs to. */
export interface CaptureJourney {
  /** The journey's id, as in the run's plan. */
  id: string;
  /** Absolute path of the journey file. Its folder gives the area. */
  file: string;
  title: string;
  /** The mock this play uses (docs/ARCHITECTURE.md, 18.4). It goes into the names of the checks. */
  mock?: string;
  /** When this run of the journey started. A journey run twice gets two batches. */
  startedAt: string;
}

export interface CaptureRequest {
  inpage: InPage;
  /** A name for the picture, such as the current screen. */
  name: string;
  /** Where the local picture is saved. Absolute path of a .png file. */
  file: string;
  /** References of elements whose content changes on every run and must be left out. */
  ignore: number[];
  /** False for `screenshot`, which never leaves the machine. */
  upload: boolean;
  /** Missing outside a journey, for example in `doctor`. Nothing is uploaded then. */
  journey?: CaptureJourney;
}

export interface CaptureOutcome {
  /** Something worth noting on the journey, such as a check that could not be sent. */
  remark?: string;
}

export interface VisualProvider {
  readonly name: string;
  capture(request: CaptureRequest): Promise<CaptureOutcome | void>;
  /** Collects results that arrive late, at the end of a run or before a pause. */
  finish(): Promise<VisualRecord>;
}
