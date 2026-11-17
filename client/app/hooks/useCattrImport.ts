import type { Entry } from "../event-logs/columns"
import { API_BASE, apiErrorMessage } from "../lib/api"

export interface CattrProject {
  name: string
}

export interface CattrUser {
  id: number
  name: string
}

export interface CattrEventLogRequest {
  project_names: string[]
  user_roles: Record<number, string>
  stored_timezone: string
}

export interface CattrEventPreview {
  events: Entry[]
  has_more: boolean
}

export interface ImportedCattrEventLog {
  id: number
  name: string
  event_count: number
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(await apiErrorMessage(response))
  return (await response.json()) as T
}

export async function loadCattrProjects(): Promise<CattrProject[]> {
  const response = await fetch(`${API_BASE}/cattr/projects`)
  if (!response.ok) throw new Error(await apiErrorMessage(response))
  const result = (await response.json()) as { projects: CattrProject[] }
  return result.projects
}

export async function loadCattrUsers(
  project_names: string[]
): Promise<CattrUser[]> {
  const result = await postJson<{ users: CattrUser[] }>("/cattr/users", {
    project_names,
  })
  return result.users
}

export function previewCattrEvents(
  request: CattrEventLogRequest
): Promise<CattrEventPreview> {
  return postJson("/cattr/preview", request)
}

export function importCattrEvents(
  request: CattrEventLogRequest
): Promise<ImportedCattrEventLog> {
  return postJson("/cattr/import", request)
}
