// Visual snapshots sit behind this small interface (docs/ARCHITECTURE.md, section 12), so the
// runner does not care whether a picture only goes to disk or is also sent to Applitools.
import type { InPage } from '../core/index.js';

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
}

export interface VisualDifference {
  journey: string;
  name: string;
  /** Link to the comparison at the provider. */
  url?: string;
}

export interface VisualProvider {
  readonly name: string;
  capture(request: CaptureRequest): Promise<void>;
  /** Collects results that arrive late, at the end of a run or before a pause. */
  finish(): Promise<VisualDifference[]>;
}
