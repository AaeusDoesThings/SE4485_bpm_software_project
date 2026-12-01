export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://127.0.0.1:8000"

export async function apiErrorMessage(response: Response): Promise<string> {
  try {
    const body: { detail?: string } = await response.json()
    return body.detail ?? `Request failed with status ${response.status}`
  } catch {
    return `Request failed with status ${response.status}`
  }
}
