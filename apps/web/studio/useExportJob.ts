"use client";

import { EXPORT_QUEUE, type ExportProposalOutput, type ExportProposalPayload } from "../lib/jobs";
import { useQueueJob } from "./useQueueJob";

/** Enqueues an `export-proposal` job and polls it until the worker returns the file. */
export const useExportJob = () => useQueueJob<ExportProposalPayload, ExportProposalOutput>(EXPORT_QUEUE);
