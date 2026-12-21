"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type AddResult, type AliasResult, type CustomData, type DomainId, type TermType, EMPTY_CUSTOM, Vocabulary,
  addAlias, addCustomTerm, parseCustomData, removeCustomTerm,
} from "./vocabulary/vocabulary";

const STORAGE_KEY = "freelance.vocabulary.v1";

/**
 * The shipped vocabulary + the user's custom terms and aliases.
 * Custom data lives in this browser (localStorage) and can be exported/imported as JSON, so that reviewed
 * terms can be promoted into the shipped vocabulary (studio/vocabulary/base.json) by a maintainer.
 */
export function useVocabulary() {
  const [custom, setCustom] = useState<CustomData>(EMPTY_CUSTOM);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? parseCustomData(JSON.parse(raw)) : null;
      if (parsed) setCustom(parsed);
    } catch {
      /* unreadable storage → start from the shipped vocabulary */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
    } catch {
      /* private mode / quota: the session still works, it just won't persist */
    }
  }, [custom, loaded]);

  const vocabulary = useMemo(() => new Vocabulary(undefined, custom), [custom]);

  const acceptNew = useCallback(
    (input: { label: string; type: TermType; domain: DomainId; aliases?: string[] }): AddResult => {
      const r = addCustomTerm(vocabulary, input);
      if (r.ok) setCustom(r.custom);
      return r;
    },
    [vocabulary],
  );

  const mapTo = useCallback(
    (termId: string, alias: string): AliasResult => {
      const r = addAlias(vocabulary, termId, alias);
      if (r.ok) setCustom(r.custom);
      return r;
    },
    [vocabulary],
  );

  const remove = useCallback((id: string) => setCustom((c) => removeCustomTerm(c, id)), []);

  const exportJson = useCallback(() => JSON.stringify({ version: 1, ...custom }, null, 2), [custom]);

  /** Merges an exported file; terms that already exist in the vocabulary are skipped, never duplicated. */
  const importJson = useCallback(
    (text: string): { ok: boolean; added: number; rejected: number } => {
      let data: CustomData | null = null;
      try {
        data = parseCustomData(JSON.parse(text));
      } catch {
        data = null;
      }
      if (!data) return { ok: false, added: 0, rejected: 0 };
      let v = vocabulary;
      let added = 0;
      let rejected = 0;
      for (const term of data.terms) {
        const r = addCustomTerm(v, { label: term.label, type: term.type, domain: term.domain, ...(term.aliases ? { aliases: term.aliases } : {}) });
        if (r.ok) {
          v = new Vocabulary(undefined, r.custom);
          added++;
        } else rejected++;
      }
      for (const [termId, aliases] of Object.entries(data.aliases)) {
        for (const a of aliases) {
          const r = addAlias(v, termId, a);
          if (r.ok) {
            if (r.custom !== v.custom) added++;
            v = new Vocabulary(undefined, r.custom);
          } else rejected++;
        }
      }
      setCustom(v.custom);
      return { ok: true, added, rejected };
    },
    [vocabulary],
  );

  return { vocabulary, custom, acceptNew, mapTo, remove, exportJson, importJson };
}
