"use client"

import { useState } from "react"
import {
  importCattrEvents,
  loadCattrProjects,
  loadCattrUsers,
  previewCattrEvents,
} from "../hooks/useCattrImport"
import type {
  CattrEventLogRequest,
  CattrEventPreview,
  CattrProject,
  CattrUser,
} from "../hooks/useCattrImport"
import styles from "./GenerateCsvSection.module.css"

interface GenerateCsvSectionProps {
  onImportComplete: (eventLogId: number) => Promise<void>
}

export default function GenerateCsvSection({
  onImportComplete,
}: GenerateCsvSectionProps) {
  const [projects, setProjects] = useState<CattrProject[]>([])
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const [selectedProjects, setSelectedProjects] = useState<string[]>([])
  const [users, setUsers] = useState<CattrUser[]>([])
  const [usersLoaded, setUsersLoaded] = useState(false)
  const [userRoles, setUserRoles] = useState<Record<number, string>>({})
  const [storedTimezone, setStoredTimezone] = useState("")
  const [preview, setPreview] = useState<CattrEventPreview>()
  const [error, setError] = useState<string>()
  const [isWorking, setIsWorking] = useState(false)

  const rolesAreComplete =
    usersLoaded &&
    users.length > 0 &&
    users.every((user) => Boolean(userRoles[user.id]?.trim()))

  const clearUsersAndPreview = () => {
    setUsers([])
    setUsersLoaded(false)
    setUserRoles({})
    setPreview(undefined)
  }

  const handleLoadProjects = async () => {
    setError(undefined)
    setIsWorking(true)
    try {
      setProjects(await loadCattrProjects())
      setProjectsLoaded(true)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to connect to Cattr."
      )
    } finally {
      setIsWorking(false)
    }
  }

  const handleProjectChange = (projectName: string, checked: boolean) => {
    setSelectedProjects((current) => {
      if (checked && current.length >= 50) return current
      return checked
        ? [...current, projectName]
        : current.filter((name) => name !== projectName)
    })
    clearUsersAndPreview()
    setError(undefined)
  }

  const handleLoadUsers = async () => {
    if (selectedProjects.length === 0) return
    setError(undefined)
    setIsWorking(true)
    try {
      const selectedUsers = await loadCattrUsers(selectedProjects)
      setUsers(selectedUsers)
      const emptyRoles: Record<number, string> = {}
      for (const user of selectedUsers) emptyRoles[user.id] = ""
      setUserRoles(emptyRoles)
      setUsersLoaded(true)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load users for the selected projects."
      )
    } finally {
      setIsWorking(false)
    }
  }

  const getRequest = (): CattrEventLogRequest => {
    const roles: Record<number, string> = {}
    for (const user of users) {
      roles[user.id] = userRoles[user.id]?.trim() ?? ""
    }
    return {
      project_names: selectedProjects,
      user_roles: roles,
      stored_timezone: storedTimezone.trim(),
    }
  }

  const handlePreview = async () => {
    if (!rolesAreComplete || !storedTimezone.trim()) return
    setError(undefined)
    setIsWorking(true)
    try {
      setPreview(await previewCattrEvents(getRequest()))
    } catch (previewError) {
      setError(
        previewError instanceof Error
          ? previewError.message
          : "Unable to preview the Cattr event log."
      )
    } finally {
      setIsWorking(false)
    }
  }

  const handleImport = async () => {
    if (!rolesAreComplete || !preview || preview.events.length === 0) return
    setError(undefined)
    setIsWorking(true)
    try {
      const imported = await importCattrEvents(getRequest())
      try {
        await onImportComplete(imported.id)
      } catch (loadError) {
        const detail =
          loadError instanceof Error ? ` ${loadError.message}` : ""
        setError(
          `Generated and saved ${imported.event_count} events, but could not open the saved log.${detail}`
        )
      }
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "Unable to generate the Cattr event log."
      )
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <div className={styles.wrapper}>
      <header className={styles.header}>
        <h2 className={styles.title}>Generate event log from Cattr</h2>
        <p className={styles.subtitle}>
          Select projects, assign business roles, and preview the events before
          importing them into the process-mining app.
        </p>
      </header>

      <div className={styles.body}>
        <section className={styles.form} aria-live="polite">
          <div className={styles.formHeader}>
            <h3 className={styles.formTitle}>Connect to Cattr</h3>
            <p className={styles.formDescription}>
              The backend reads Cattr&apos;s configured database. The generated
              CSV is kept in memory and is not saved to a file. If the
              connection fails, configure the Cattr database account in the
              repository-root <code>.env</code> file. Each project name
              becomes a Case ID, each task name an activity, and each
              interval&apos;s end time its timestamp. A project should represent
              one process instance to be a meaningful Case ID.
            </p>
          </div>

          <div className={styles.formActions}>
            <button
              className={styles.submitButton}
              type="button"
              onClick={handleLoadProjects}
              disabled={isWorking}
            >
              {isWorking && !projectsLoaded
                ? "Connecting..."
                : "Connect and load projects"}
            </button>
          </div>

          {projectsLoaded && projects.length === 0 && (
            <p className={styles.emptyState}>
              No Cattr projects with active time intervals were found.
            </p>
          )}

          {projectsLoaded && projects.length > 0 && (
            <fieldset className={styles.projectFieldset} disabled={isWorking}>
              <legend className={styles.label}>
                Projects to include (up to 50)
              </legend>
              <div className={styles.projectList}>
                {projects.map((project) => (
                  <label className={styles.option} key={project.name}>
                    <input
                      type="checkbox"
                      checked={selectedProjects.includes(project.name)}
                      disabled={
                        !selectedProjects.includes(project.name) &&
                        selectedProjects.length >= 50
                      }
                      onChange={(event) =>
                        handleProjectChange(
                          project.name,
                          event.currentTarget.checked
                        )
                      }
                    />
                    <span>{project.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {selectedProjects.length > 0 && (
            <div className={styles.sectionBlock}>
              <div className={styles.formHeader}>
                <h3 className={styles.formTitle}>Map users to business roles</h3>
                <p className={styles.formDescription}>
                  Cattr identifies people, not their business role. Choose a
                  role for each user whose time entries are included.
                </p>
              </div>
              {!usersLoaded && (
                <div className={styles.formActions}>
                  <button
                    className={styles.secondaryButton}
                    type="button"
                    onClick={handleLoadUsers}
                    disabled={isWorking}
                  >
                    {isWorking ? "Loading users..." : "Load project users"}
                  </button>
                </div>
              )}
              {usersLoaded && (
                <>
                  <div className={styles.userList}>
                    {users.map((user) => (
                      <label className={styles.field} key={user.id}>
                        <span className={styles.label}>
                          {user.name} (Cattr user {user.id})
                        </span>
                        <input
                          className={styles.input}
                          value={userRoles[user.id] ?? ""}
                          onChange={(event) => {
                            const role = event.currentTarget.value
                            setUserRoles((current) => ({
                              ...current,
                              [user.id]: role,
                            }))
                            setPreview(undefined)
                            setError(undefined)
                          }}
                          placeholder="e.g. HR Manager"
                          maxLength={255}
                          disabled={isWorking}
                          required
                        />
                      </label>
                    ))}
                  </div>

                  <label className={styles.field}>
                    <span className={styles.label}>
                      Timezone used by Cattr
                    </span>
                    <input
                      className={styles.input}
                      value={storedTimezone}
                      onChange={(event) => {
                        setStoredTimezone(event.currentTarget.value)
                        setPreview(undefined)
                        setError(undefined)
                      }}
                      placeholder="America/Chicago"
                      maxLength={64}
                      disabled={isWorking}
                      required
                    />
                    <span className={styles.helpText}>
                      Cattr stores these timestamps without a timezone. Use the
                      timezone configured for your Cattr data.
                    </span>
                  </label>

                  <div className={styles.formActions}>
                    <button
                      className={styles.submitButton}
                      type="button"
                      onClick={handlePreview}
                      disabled={
                        isWorking || !rolesAreComplete || !storedTimezone.trim()
                      }
                    >
                      {isWorking ? "Preparing preview..." : "Preview event log"}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {preview && (
            <div className={styles.previewSection}>
              <div className={styles.formHeader}>
                <h3 className={styles.formTitle}>Event preview</h3>
                <p className={styles.previewSummary}>
                  Showing {preview.events.length} event
                  {preview.events.length === 1 ? "" : "s"}
                  {preview.has_more ? " (first 50 rows; more are available)." : "."}
                </p>
              </div>
              {preview.events.length > 0 ? (
                <div className={styles.previewTableWrapper}>
                  <table className={styles.previewTable}>
                    <thead>
                      <tr>
                        <th>Case ID</th>
                        <th>Activity</th>
                        <th>Timestamp</th>
                        <th>Role</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.events.map((event, index) => (
                        <tr key={`${event.Case_ID}-${index}`}>
                          <td>{event.Case_ID}</td>
                          <td>{event.Activity}</td>
                          <td>{event.Timestamp}</td>
                          <td>{event.Role}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className={styles.emptyState}>
                  No event rows were found in the selected projects.
                </p>
              )}
              <div className={styles.formActions}>
                <button
                  className={styles.secondaryButton}
                  type="button"
                  onClick={() => setPreview(undefined)}
                  disabled={isWorking}
                >
                  Back to mapping
                </button>
                <button
                  className={styles.submitButton}
                  type="button"
                  onClick={handleImport}
                  disabled={
                    isWorking || !rolesAreComplete || preview.events.length === 0
                  }
                >
                  {isWorking ? "Generating and importing..." : "Generate CSV & analyze"}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
