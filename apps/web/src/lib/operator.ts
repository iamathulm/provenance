"use client";

import { useQuery } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";
import type { components } from "./api/schema";

export type Overview = components["schemas"]["OperatorOut"];

/** Also decides whether the shell shows the Operator link: a 403 means "not an operator". */
export function useOperator() {
  return useQuery({
    queryKey: ["operator"],
    queryFn: async () => unwrap(await api.GET("/v1/operator/overview")),
    retry: false,
    staleTime: 60_000,
  });
}
