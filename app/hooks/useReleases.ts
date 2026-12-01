"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { releasesService } from "@/app/services";
import { Release } from "@/app/types";
import { ApiError } from "@/app/lib/api";

const isLocalEnv = (process.env.NEXT_PUBLIC_ENV ?? "LOCAL").toUpperCase() === "LOCAL";

function createLocalFallbackRelease(): Release {
  return {
    id: "local-preview-release",
    versionName: "0.0.0-local-preview",
    versionCode: 0,
    environment: "development",
    releaseNotes:
      "Version factice affichée uniquement dans l'environnement local pour tester l'UI des téléchargements.",
    apkUrl: "",
    downloadUrl: "/",
    createdAt: new Date().toISOString(),
    mock: true,
  };
}

interface UseReleasesResult {
  releases: Release[];
  total: number;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

type ReleaseResult = { release: Release | null; error: string | null };

// Fetching returns data only, even when the service throws synchronously.
// React state is updated after the result is available, not inside this function.
async function readRelease(): Promise<ReleaseResult> {
  try {
    const data = await releasesService.getLatest();
    if (data) return { release: data, error: null };
    if (isLocalEnv) return { release: createLocalFallbackRelease(), error: null };
    return { release: null, error: "Aucune version disponible pour le moment." };
  } catch (err) {
    if (isLocalEnv) return { release: createLocalFallbackRelease(), error: null };
    const error = err instanceof ApiError
      ? `Erreur ${err.status}: ${err.message}`
      : err instanceof Error ? err.message : "Une erreur est survenue";
    return { release: null, error };
  }
}

export function useReleases(): UseReleasesResult {
  const [releases, setReleases] = useState<Release[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const applyResult = useCallback((result: ReleaseResult, id: number) => {
    if (requestId.current !== id) return;
    if (result.release) {
      setReleases([result.release]);
      setTotal(1);
    }
    setError(result.error);
    setLoading(false);
  }, []);

  const fetchReleases = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    const result = await readRelease();
    applyResult(result, id);
  }, [applyResult]);

  useEffect(() => {
    const id = ++requestId.current;
    // Initial state is already loading; apply only the asynchronous result.
    void readRelease().then((result) => applyResult(result, id));
    return () => {
      // Invalidate both the initial request and any refetch on unmount.
      requestId.current += 1;
    };
  }, [applyResult]);

  return {
    releases,
    total,
    loading,
    error,
    refetch: fetchReleases,
  };
}
